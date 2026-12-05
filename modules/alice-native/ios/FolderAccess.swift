import Foundation
import UIKit
import UniformTypeIdentifiers
import PDFKit
import Vision
import QuickLook

/// Folders the user chose with the Files picker ("Choose folders"), kept as bookmarks so access survives app
/// restarts. Read-only: Alice lists, reads and previews files; it never writes, moves or deletes them.
final class FolderAccess: NSObject, UIDocumentPickerDelegate, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  static let shared = FolderAccess()
  private let key = "alice.folders.v1"
  private var pickCompletion: ((URL?) -> Void)?
  private var previewURL: URL?
  private var previewScope: URL?

  // MARK: stored folders
  private func load() -> [[String: String]] { (UserDefaults.standard.array(forKey: key) as? [[String: String]]) ?? [] }
  private func save(_ v: [[String: String]]) { UserDefaults.standard.set(v, forKey: key) }

  /// Resolve a folder's bookmark. Returns the URL (not yet accessed) or an error message.
  func resolve(_ id: String) -> (URL?, String?) {
    guard var entry = load().first(where: { $0["id"] == id }), let b64 = entry["bookmark"], let data = Data(base64Encoded: b64) else {
      return (nil, "That folder is no longer in Alice's list.")
    }
    var stale = false
    do {
      let url = try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
      if stale, url.startAccessingSecurityScopedResource() {
        defer { url.stopAccessingSecurityScopedResource() }
        if let fresh = try? url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil) {
          entry["bookmark"] = fresh.base64EncodedString()
          save(load().map { $0["id"] == id ? entry : $0 })
        }
      }
      return (url, nil)
    } catch {
      return (nil, "Alice can't reach this folder any more (it was moved, deleted, or access was removed). Choose it again in Settings.")
    }
  }

  func list() -> [[String: Any]] {
    load().map { e in
      let id = e["id"] ?? ""
      let (url, err) = resolve(id)
      var ok = false
      var why = err
      if let url = url {
        if url.startAccessingSecurityScopedResource() {
          defer { url.stopAccessingSecurityScopedResource() }
          var isDir: ObjCBool = false
          ok = FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) && isDir.boolValue
          if !ok { why = "The folder can't be found (it may have been moved or deleted)." }
        } else { why = "iPhone refused access to this folder. Choose it again in Settings." }
      }
      var r: [String: Any] = ["id": id, "name": e["name"] ?? "Folder", "ok": ok]
      if let why = why, !ok { r["error"] = why }
      return r
    }
  }

  func remove(_ id: String) -> Bool {
    let before = load()
    let after = before.filter { $0["id"] != id }
    save(after)
    return after.count != before.count
  }

  // MARK: picking
  func pick(from vc: UIViewController, done: @escaping ([String: String]?) -> Void) {
    let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder], asCopy: false)
    picker.allowsMultipleSelection = false
    picker.delegate = self
    pickCompletion = { [weak self] url in
      guard let self = self, let url = url else { return done(nil) }
      let ok = url.startAccessingSecurityScopedResource()
      defer { if ok { url.stopAccessingSecurityScopedResource() } }
      guard let data = try? url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil) else { return done(nil) }
      let id = UUID().uuidString
      let entry = ["id": id, "name": url.lastPathComponent, "bookmark": data.base64EncodedString()]
      var all = self.load().filter { $0["name"] != url.lastPathComponent || $0["bookmark"] != entry["bookmark"] }
      all.append(entry)
      self.save(all)
      done(["id": id, "name": url.lastPathComponent])
    }
    vc.present(picker, animated: true)
  }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { pickCompletion?(urls.first); pickCompletion = nil }
  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { pickCompletion?(nil); pickCompletion = nil }

  // MARK: reading
  func walk(_ id: String, maxFiles: Int) -> [String: Any] {
    let (u, err) = resolve(id)
    guard let root = u else { return ["ok": false, "error": err ?? "Folder not available.", "files": []] }
    guard root.startAccessingSecurityScopedResource() else { return ["ok": false, "error": "iPhone refused access to this folder. Choose it again in Settings.", "files": []] }
    defer { root.stopAccessingSecurityScopedResource() }
    let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
    guard let en = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles, .skipsPackageDescendants]) else {
      return ["ok": false, "error": "The folder can't be opened.", "files": []]
    }
    var files: [[String: Any]] = []
    let base = root.standardizedFileURL.path
    for case let url as URL in en {
      guard let v = try? url.resourceValues(forKeys: Set(keys)), v.isRegularFile == true else { continue }
      var rel = url.standardizedFileURL.path
      if rel.hasPrefix(base) { rel = String(rel.dropFirst(base.count)) }
      if rel.hasPrefix("/") { rel = String(rel.dropFirst()) }
      files.append(["rel": rel, "uri": url.absoluteString, "size": v.fileSize ?? 0, "mtime": (v.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000])
      if files.count >= maxFiles { break }
    }
    return ["ok": true, "files": files]
  }

  private func ocr(_ cg: CGImage) -> String {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    return (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
  }

  /// Text of one file: plain text, RTF, PDF (text layer, or OCR of the first pages of a scan), images (OCR).
  /// Word documents come back as base64 ("docx-base64") and are unzipped in JavaScript.
  func extract(_ id: String, rel: String, maxChars: Int, allowOCR: Bool) -> [String: Any] {
    let (u, err) = resolve(id)
    guard let root = u else { return ["ok": false, "text": "", "method": "none", "error": err ?? "Folder not available."] }
    guard root.startAccessingSecurityScopedResource() else { return ["ok": false, "text": "", "method": "none", "error": "Access to the folder was refused."] }
    defer { root.stopAccessingSecurityScopedResource() }
    let url = root.appendingPathComponent(rel)
    let ext = url.pathExtension.lowercased()
    func cap(_ s: String) -> String { s.count > maxChars ? String(s.prefix(maxChars)) : s }
    switch ext {
    case "txt", "md", "csv", "json", "log", "html", "htm", "xml", "tsv":
      if let s = try? String(contentsOf: url, encoding: .utf8) { return ["ok": true, "text": cap(s), "method": "text"] }
      if let s = try? String(contentsOf: url, encoding: .isoLatin1) { return ["ok": true, "text": cap(s), "method": "text"] }
      return ["ok": false, "text": "", "method": "text", "error": "Couldn't read the text (it may not be downloaded from iCloud)."]
    case "rtf":
      if let a = try? NSAttributedString(url: url, options: [.documentType: NSAttributedString.DocumentType.rtf], documentAttributes: nil) { return ["ok": true, "text": cap(a.string), "method": "rtf"] }
      return ["ok": false, "text": "", "method": "rtf", "error": "Couldn't read this RTF file."]
    case "pdf":
      guard let doc = PDFDocument(url: url) else { return ["ok": false, "text": "", "method": "pdf", "error": "Couldn't open this PDF (it may be locked or not downloaded)."] }
      if doc.isLocked { return ["ok": false, "text": "", "method": "pdf", "error": "This PDF is password-protected."] }
      let s = doc.string ?? ""
      if s.trimmingCharacters(in: .whitespacesAndNewlines).count >= 40 || !allowOCR { return ["ok": true, "text": cap(s), "method": "pdf-text"] }
      var out = ""
      for i in 0..<min(doc.pageCount, 4) {
        guard let p = doc.page(at: i) else { continue }
        let r = p.bounds(for: .mediaBox)
        let w: CGFloat = 1800
        let img = p.thumbnail(of: CGSize(width: w, height: w * r.height / max(r.width, 1)), for: .mediaBox)
        if let cg = img.cgImage { out += ocr(cg) + "\n" }
      }
      return ["ok": true, "text": cap(out), "method": "pdf-ocr"]
    case "jpg", "jpeg", "png", "heic", "heif", "tif", "tiff":
      guard allowOCR else { return ["ok": true, "text": "", "method": "image"] }
      guard let img = UIImage(contentsOfFile: url.path), let cg = img.cgImage else { return ["ok": false, "text": "", "method": "ocr", "error": "Couldn't open this picture."] }
      return ["ok": true, "text": cap(ocr(cg)), "method": "ocr"]
    case "docx", "xlsx":
      guard let d = try? Data(contentsOf: url), d.count < 25_000_000 else { return ["ok": false, "text": "", "method": ext, "error": ext == "xlsx" ? "Couldn't read this spreadsheet." : "Couldn't read this Word document."] }
      return ["ok": true, "text": d.base64EncodedString(), "method": "\(ext)-base64"]
    default:
      return ["ok": true, "text": "", "method": "name-only"]
    }
  }

  // MARK: preview ("Open")
  func open(_ id: String, rel: String, from vc: UIViewController) -> Bool {
    let (u, _) = resolve(id)
    guard let root = u, root.startAccessingSecurityScopedResource() else { return false }
    if let old = previewScope { old.stopAccessingSecurityScopedResource() }
    previewScope = root
    let url = root.appendingPathComponent(rel)
    guard FileManager.default.fileExists(atPath: url.path) else { root.stopAccessingSecurityScopedResource(); previewScope = nil; return false }
    previewURL = url
    let q = QLPreviewController()
    q.dataSource = self
    q.delegate = self
    vc.present(q, animated: true)
    return true
  }
  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { previewURL == nil ? 0 : 1 }
  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { previewURL! as NSURL }
  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    previewScope?.stopAccessingSecurityScopedResource(); previewScope = nil; previewURL = nil
  }
}
