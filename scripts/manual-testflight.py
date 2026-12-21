#!/usr/bin/env python3
"""Manual TestFlight signing; Apple account resources are never created or deleted."""
import base64
import datetime as dt
import hashlib
import json
import os
import pathlib
import plistlib
import re
import secrets
import subprocess
import sys
import tempfile
import unittest
import zipfile

def validate_profile(profile, team, bundle, now):
    ent = profile.get("Entitlements", {})
    expiry = profile.get("ExpirationDate")
    if isinstance(expiry, dt.datetime) and expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=dt.timezone.utc)
    uuid = profile.get("UUID", "")
    if not re.fullmatch(r"[A-Fa-f0-9]{8}(?:-[A-Fa-f0-9]{4}){3}-[A-Fa-f0-9]{12}", uuid):
        raise ValueError("Invalid profile UUID")
    if not isinstance(expiry, dt.datetime) or expiry <= now:
        raise ValueError("Distribution profile expired")
    if profile.get("ProvisionedDevices") or profile.get("ProvisionsAllDevices") or ent.get("get-task-allow", False):
        raise ValueError("App Store distribution profile required")
    if team not in profile.get("TeamIdentifier", []) or ent.get("application-identifier") != team + "." + bundle:
        raise ValueError("Profile does not match team and exact app ID")
    certs = profile.get("DeveloperCertificates", [])
    if not certs or any(not isinstance(c, bytes) for c in certs):
        raise ValueError("Profile lacks signing certificate")
    return uuid, {hashlib.sha1(c).hexdigest().upper() for c in certs}

def run(*args, capture=False):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE if capture else None).stdout

def decode(value):
    return base64.b64decode("".join(value.split()), validate=True)

def main(bundle):
    names = ("APPLE_TEAM_ID", "ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_P8", "IOS_DISTRIBUTION_P12_BASE64", "IOS_DISTRIBUTION_P12_PASSWORD", "IOS_PROVISIONING_PROFILE_BASE64")
    missing = [name for name in names if not os.getenv(name)]
    if missing:
        raise SystemExit("Missing signing secrets (no automatic fallback): " + ", ".join(missing))
    team = os.environ["APPLE_TEAM_ID"]
    if not re.fullmatch(r"[A-Z0-9]{10}", team):
        raise SystemExit("Invalid Apple team ID")
    config = json.loads(pathlib.Path("app.json").read_text())["expo"]
    if config["ios"]["bundleIdentifier"] != bundle:
        raise SystemExit("Unexpected app ID")
    workspaces = list(pathlib.Path("ios").glob("*.xcworkspace"))
    if len(workspaces) != 1:
        raise SystemExit("Expected one generated Xcode workspace")
    workspace = workspaces[0]
    scheme = workspace.stem
    project = pathlib.Path("ios") / (scheme + ".xcodeproj")
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="manual-ios-signing-", dir=os.environ["RUNNER_TEMP"]) as tmp:
        root = pathlib.Path(tmp)
        keychain = root / "signing.keychain-db"
        p12 = root / "distribution.p12"
        profile = root / "app.mobileprovision"
        installed = None
        previous = []
        password = secrets.token_hex(24)
        try:
            p12.write_bytes(decode(os.environ.pop("IOS_DISTRIBUTION_P12_BASE64")))
            profile.write_bytes(decode(os.environ.pop("IOS_PROVISIONING_PROFILE_BASE64")))
            decoded = plistlib.loads(run("security", "cms", "-D", "-i", str(profile), capture=True))
            uuid, fingerprints = validate_profile(decoded, team, bundle, dt.datetime.now(dt.timezone.utc))
            previous = re.findall(r'"([^"]+)"', run("security", "list-keychains", "-d", "user", capture=True).decode())
            run("security", "create-keychain", "-p", password, str(keychain))
            run("security", "set-keychain-settings", "-lut", "3600", str(keychain))
            run("security", "unlock-keychain", "-p", password, str(keychain))
            run("security", "list-keychains", "-d", "user", "-s", str(keychain), *previous)
            run("security", "import", str(p12), "-k", str(keychain), "-P", os.environ.pop("IOS_DISTRIBUTION_P12_PASSWORD"), "-T", "/usr/bin/codesign")
            p12.unlink()
            run("security", "set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", password, str(keychain))
            identities = run("security", "find-identity", "-v", "-p", "codesigning", str(keychain), capture=True).decode()
            matches = set(re.findall(r'([A-F0-9]{40})\s+"Apple Distribution:', identities)) & fingerprints
            if len(matches) != 1:
                raise ValueError("Existing distribution identity does not match the profile")
            identity = matches.pop()
            profiles = pathlib.Path.home() / "Library/Developer/Xcode/UserData/Provisioning Profiles"
            profiles.mkdir(parents=True, exist_ok=True)
            target = profiles / (uuid + ".mobileprovision")
            if target.exists():
                raise ValueError("Unexpected pre-existing profile in temporary CI runner")
            target.write_bytes(profile.read_bytes())
            installed = target
            # Only configure the generated application target; never apply a profile to CocoaPods.
            ruby = """require 'xcodeproj'
p = Xcodeproj::Project.open(ARGV[0])
apps = p.targets.select { |t| t.product_type == 'com.apple.product-type.application' }
abort 'Expected one application target; add explicit profiles for any extra targets' unless apps.size == 1 && apps.first.name == ARGV[1]
abort 'Additional embedded targets require explicit signing profiles' if p.targets.any? { |t| t.product_type.to_s.include?('extension') || t.product_type.to_s.include?('watch') }
t = apps.first
t.build_configurations.select { |c| c.name == 'Release' }.each do |c|
  s = c.build_settings
  s['CODE_SIGN_STYLE'] = 'Manual'
  s['DEVELOPMENT_TEAM'] = ARGV[2]
  s['CODE_SIGN_IDENTITY'] = 'Apple Distribution'
  s['CODE_SIGN_IDENTITY[sdk=iphoneos*]'] = 'Apple Distribution'
  s['PROVISIONING_PROFILE_SPECIFIER'] = ARGV[3]
  s['PROVISIONING_PROFILE'] = ARGV[4]
end
p.root_object.attributes['TargetAttributes'] ||= {}
p.root_object.attributes['TargetAttributes'][t.uuid] ||= {}
p.root_object.attributes['TargetAttributes'][t.uuid]['ProvisioningStyle'] = 'Manual'
p.save
"""
            run("ruby", "-e", ruby, str(project), scheme, team, decoded["Name"], uuid)
            archive = root / "app.xcarchive"
            run("xcodebuild", "-workspace", str(workspace), "-scheme", scheme, "-configuration", "Release", "-destination", "generic/platform=iOS", "-archivePath", str(archive), "archive")
            output = root / "export"
            options = root / "ExportOptions.plist"
            options.write_bytes(plistlib.dumps({"method": "app-store-connect", "destination": "export", "teamID": team, "signingStyle": "manual", "signingCertificate": identity, "provisioningProfiles": {bundle: uuid}, "manageAppVersionAndBuildNumber": False, "testFlightInternalTestingOnly": False}))
            run("xcodebuild", "-exportArchive", "-archivePath", str(archive), "-exportOptionsPlist", str(options), "-exportPath", str(output))
            ipas = list(output.glob("*.ipa"))
            if len(ipas) != 1:
                raise ValueError("Expected one exported IPA")
            unpack = root / "verified"
            run("unzip", "-q", str(ipas[0]), "-d", str(unpack))
            apps = list((unpack / "Payload").glob("*.app"))
            if len(apps) != 1:
                raise ValueError("Expected one signed application")
            app = apps[0]
            info = plistlib.loads((app / "Info.plist").read_bytes())
            if info["CFBundleIdentifier"] != bundle or info["CFBundleVersion"] != str(config["ios"]["buildNumber"]):
                raise ValueError("Exported app ID or build number mismatch")
            run("codesign", "--verify", "--deep", "--strict", str(app))
            ent = plistlib.loads(run("codesign", "-d", "--entitlements", ":-", str(app), capture=True))
            if ent.get("application-identifier") != team + "." + bundle or ent.get("get-task-allow", False):
                raise ValueError("Exported app is not distribution signed for this team and app")
            embedded = plistlib.loads(run("security", "cms", "-D", "-i", str(app / "embedded.mobileprovision"), capture=True))
            embedded_uuid, embedded_certs = validate_profile(embedded, team, bundle, dt.datetime.now(dt.timezone.utc))
            if embedded_uuid != uuid or identity not in embedded_certs:
                raise ValueError("Exported app provisioning profile mismatch")
            # The upload credential is used only after local signing/verification succeeds.
            api = root / "api.json"
            api.write_text(json.dumps({"key_id": os.environ["ASC_KEY_ID"], "issuer_id": os.environ["ASC_ISSUER_ID"], "key": os.environ.pop("ASC_KEY_P8"), "in_house": False}))
            run("fastlane", "pilot", "upload", "--ipa", str(ipas[0]), "--api_key_path", str(api), "--skip_waiting_for_build_processing", "true", "--distribute_external", "false")
            print("TestFlight upload accepted; Apple processing is separate.")
        finally:
            if installed is not None:
                installed.unlink(missing_ok=True)
            if previous:
                subprocess.run(["security", "list-keychains", "-d", "user", "-s", *previous], check=False)
            if keychain.exists():
                subprocess.run(["security", "delete-keychain", str(keychain)], check=False)

class ProfileTests(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime.now(dt.timezone.utc)
        self.team = "QMCG6Z35CN"
        self.bundle = "example.app"
        self.profile = {"UUID": "01234567-89ab-cdef-0123-456789abcdef", "TeamIdentifier": [self.team], "ExpirationDate": self.now + dt.timedelta(days=1), "Entitlements": {"application-identifier": self.team + "." + self.bundle}, "DeveloperCertificates": [b"certificate"]}
    def check(self):
        return validate_profile(self.profile, self.team, self.bundle, self.now)
    def test_valid(self):
        self.assertEqual(self.check()[0], self.profile["UUID"])
    def test_wrong_app(self):
        self.profile["Entitlements"]["application-identifier"] = self.team + ".wrong"
        with self.assertRaises(ValueError): self.check()
    def test_wrong_team(self):
        self.profile["TeamIdentifier"] = ["OTHERTEAM1"]
        with self.assertRaises(ValueError): self.check()
    def test_expired(self):
        self.profile["ExpirationDate"] = self.now - dt.timedelta(seconds=1)
        with self.assertRaises(ValueError): self.check()
    def test_development(self):
        self.profile["Entitlements"]["get-task-allow"] = True
        with self.assertRaises(ValueError): self.check()
    def test_device_profile(self):
        self.profile["ProvisionedDevices"] = ["fake-device"]
        with self.assertRaises(ValueError): self.check()
    def test_missing_certificate(self):
        self.profile["DeveloperCertificates"] = []
        with self.assertRaises(ValueError): self.check()

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    elif len(sys.argv) == 2:
        try:
            main(sys.argv[1])
        except subprocess.CalledProcessError as exc:
            # Do not include command arguments: an import command may contain a password.
            raise SystemExit("Signing command failed: " + str(exc.returncode)) from None
        except (ValueError, KeyError, OSError):
            # Never print secret-containing values.
            raise SystemExit("Signing validation failed; check profile, identity and runner configuration.") from None
    else:
        raise SystemExit("Usage: manual-testflight.py APP_BUNDLE_ID | --self-test")
