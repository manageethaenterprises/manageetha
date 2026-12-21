const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

/**
 * Electron-builder afterPack hook.
 * Embeds the multi-resolution Windows icon and version metadata directly into
 * the packaged executable via rcedit without invoking winCodeSign symlinks.
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;

  const projectDir = context.projectDir || path.resolve(__dirname, "..");
  const iconPath = path.join(projectDir, "assets", "icon.ico");
  const productFilename = context.packager.appInfo.productFilename || "Inspenox Business Suite";
  const version = context.packager.appInfo.version || "1.0.1";
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`);

  if (!fs.existsSync(exePath)) {
    throw new Error(`afterPack: executable not found at ${exePath}`);
  }
  if (!fs.existsSync(iconPath)) {
    throw new Error(`afterPack: icon.ico not found at ${iconPath}`);
  }

  const archName = process.arch === "ia32" ? "rcedit.exe" : "rcedit-x64.exe";
  const rceditExe = path.join(projectDir, "node_modules", "rcedit", "bin", archName);
  if (!fs.existsSync(rceditExe)) {
    throw new Error(`afterPack: rcedit binary not found at ${rceditExe}`);
  }

  const args = [
    exePath,
    "--set-icon", iconPath,
    "--set-file-version", version,
    "--set-product-version", version,
    "--set-version-string", "ProductName", "Inspenox Business Suite",
    "--set-version-string", "FileDescription", "Inspenox Business Suite",
    "--set-version-string", "CompanyName", "Inspenox",
    "--set-version-string", "InternalName", "Inspenox Business Suite",
    "--set-version-string", "OriginalFilename", `${productFilename}.exe`,
    "--set-version-string", "LegalCopyright", "Copyright (c) 2026 Inspenox"
  ];

  console.log(`  • afterPack       embedding icon & metadata via ${archName} into ${productFilename}.exe`);
  execFileSync(rceditExe, args, { stdio: "inherit" });
};
