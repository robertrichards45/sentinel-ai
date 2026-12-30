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
        installed = []
        widget_bundle = bundle + ".widget"
        widget_b64 = os.environ.pop("IOS_WIDGET_PROVISIONING_PROFILE_BASE64", "")
        widget = None
        previous = []
        password = secrets.token_hex(24)
        try:
            p12.write_bytes(decode(os.environ.pop("IOS_DISTRIBUTION_P12_BASE64")))
            profile.write_bytes(decode(os.environ.pop("IOS_PROVISIONING_PROFILE_BASE64")))
            decoded = plistlib.loads(run("security", "cms", "-D", "-i", str(profile), capture=True))
            uuid, fingerprints = validate_profile(decoded, team, bundle, dt.datetime.now(dt.timezone.utc))
            if widget_b64:
                widget_profile = root / "widget.mobileprovision"
                widget_profile.write_bytes(decode(widget_b64))
                widget_decoded = plistlib.loads(run("security", "cms", "-D", "-i", str(widget_profile), capture=True))
                widget_uuid, widget_fps = validate_profile(widget_decoded, team, widget_bundle, dt.datetime.now(dt.timezone.utc))
                widget = (widget_profile, widget_decoded, widget_uuid, widget_fps)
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
            if widget is not None and identity not in widget[3]:
                raise ValueError("Widget profile does not include the distribution identity")
            profiles = pathlib.Path.home() / "Library/Developer/Xcode/UserData/Provisioning Profiles"
            profiles.mkdir(parents=True, exist_ok=True)
            target = profiles / (uuid + ".mobileprovision")
            if target.exists():
                raise ValueError("Unexpected pre-existing profile in temporary CI runner")
            target.write_bytes(profile.read_bytes())
            installed.append(target)
            if widget is not None:
                widget_target = profiles / (widget[2] + ".mobileprovision")
                if widget_target.exists():
                    raise ValueError("Unexpected pre-existing profile in temporary CI runner")
                widget_target.write_bytes(widget[0].read_bytes())
                installed.append(widget_target)
            # Configure the app target and, when present, the one widget extension. Never touch CocoaPods targets.
            ruby = """require 'xcodeproj'
p = Xcodeproj::Project.open(ARGV[0])
apps = p.targets.select { |t| t.product_type == 'com.apple.product-type.application' }
abort 'Expected one application target' unless apps.size == 1 && apps.first.name == ARGV[1]
abort 'Watch targets are not supported by this signing script' if p.targets.any? { |t| t.product_type.to_s.include?('watch') }
exts = p.targets.select { |t| t.product_type.to_s.include?('extension') }
abort 'Expected at most one extension (the widget)' if exts.size > 1
abort 'The widget extension needs IOS_WIDGET_PROVISIONING_PROFILE_BASE64' if exts.any? && ARGV[5].to_s.empty?
sign = lambda do |t, name, uuid|
  t.build_configurations.select { |c| c.name == 'Release' }.each do |c|
    s = c.build_settings
    s['CODE_SIGN_STYLE'] = 'Manual'
    s['DEVELOPMENT_TEAM'] = ARGV[2]
    s['CODE_SIGN_IDENTITY'] = 'Apple Distribution'
    s['CODE_SIGN_IDENTITY[sdk=iphoneos*]'] = 'Apple Distribution'
    s['PROVISIONING_PROFILE_SPECIFIER'] = name
    s['PROVISIONING_PROFILE'] = uuid
  end
  p.root_object.attributes['TargetAttributes'] ||= {}
  p.root_object.attributes['TargetAttributes'][t.uuid] ||= {}
  p.root_object.attributes['TargetAttributes'][t.uuid]['ProvisioningStyle'] = 'Manual'
end
sign.call(apps.first, ARGV[3], ARGV[4])
exts.each do |e|
  ids = e.build_configurations.select { |c| c.name == 'Release' }.map { |c| c.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] }
  abort 'Widget bundle identifier mismatch' unless ids.all? { |i| i == ARGV[7] }
  sign.call(e, ARGV[5], ARGV[6])
end
p.save
"""
            widget_args = [widget[1]["Name"], widget[2]] if widget is not None else ["", ""]
            run("ruby", "-e", ruby, str(project), scheme, team, decoded["Name"], uuid, *widget_args, widget_bundle)
            archive = root / "app.xcarchive"
            run("xcodebuild", "-workspace", str(workspace), "-scheme", scheme, "-configuration", "Release", "-destination", "generic/platform=iOS", "-archivePath", str(archive), "archive")
            output = root / "export"
            options = root / "ExportOptions.plist"
            options.write_bytes(plistlib.dumps({"method": "app-store-connect", "destination": "export", "teamID": team, "signingStyle": "manual", "signingCertificate": identity, "provisioningProfiles": ({bundle: uuid, widget_bundle: widget[2]} if widget is not None else {bundle: uuid}), "manageAppVersionAndBuildNumber": False, "testFlightInternalTestingOnly": False}))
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
            appexes = list((app / "PlugIns").glob("*.appex")) if (app / "PlugIns").is_dir() else []
            if widget is None and appexes:
                raise ValueError("App contains an extension but no widget profile was provided")
            if widget is not None:
                if len(appexes) != 1:
                    raise ValueError("Expected exactly one embedded widget")
                winfo = plistlib.loads((appexes[0] / "Info.plist").read_bytes())
                wembedded = plistlib.loads(run("security", "cms", "-D", "-i", str(appexes[0] / "embedded.mobileprovision"), capture=True))
                wuuid, wcerts = validate_profile(wembedded, team, widget_bundle, dt.datetime.now(dt.timezone.utc))
                if winfo["CFBundleIdentifier"] != widget_bundle or wuuid != widget[2] or identity not in wcerts:
                    raise ValueError("Exported widget signing mismatch")
            # The upload credential is used only after local signing/verification succeeds.
            api = root / "api.json"
            api.write_text(json.dumps({"key_id": os.environ["ASC_KEY_ID"], "issuer_id": os.environ["ASC_ISSUER_ID"], "key": os.environ.pop("ASC_KEY_P8"), "in_house": False}))
            run("fastlane", "pilot", "upload", "--ipa", str(ipas[0]), "--api_key_path", str(api), "--skip_waiting_for_build_processing", "true", "--distribute_external", "false")
            print("TestFlight upload accepted; Apple processing is separate.")
        finally:
            for item in installed:
                item.unlink(missing_ok=True)
            if previous:
                subprocess.run(["security", "list-keychains", "-d", "user", "-s", *previous], check=False)
            if keychain.exists():
                subprocess.run(["security", "delete-keychain", str(keychain)], check=False)

class ProfileTests(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime.now(dt.timezone.utc)
        self.team = "TEAM123456"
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
        except ValueError as exc:
            # Validation errors from validate_profile / main are static non-secret diagnostics.
            raise SystemExit("Signing validation failed: " + str(exc)) from None
        except (KeyError, OSError):
            # Never print secret-containing values.
            raise SystemExit("Signing validation failed; check profile, identity and runner configuration.") from None
    else:
        raise SystemExit("Usage: manual-testflight.py APP_BUNDLE_ID | --self-test")
