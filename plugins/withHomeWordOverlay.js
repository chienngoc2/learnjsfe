const {
  withAndroidManifest,
  withMainApplication,
  withDangerousMod,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const SERVICE_NAME = ".overlay.HomeWordOverlayService";

function ensurePermission(manifest, permission, extraAttrs = {}) {
  manifest["uses-permission"] = manifest["uses-permission"] || [];
  const exists = manifest["uses-permission"].some(
    (item) => item.$?.["android:name"] === permission
  );
  if (!exists) {
    manifest["uses-permission"].push({
      $: {
        "android:name": permission,
        ...extraAttrs,
      },
    });
  }
}

const withHomeWordOverlay = (config) => {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$ = manifest.$ || {};
    if (!manifest.$["xmlns:tools"]) {
      manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    }

    ensurePermission(manifest, "android.permission.SYSTEM_ALERT_WINDOW");
    ensurePermission(manifest, "android.permission.PACKAGE_USAGE_STATS", {
      "tools:ignore": "ProtectedPermissions",
    });
    ensurePermission(manifest, "android.permission.FOREGROUND_SERVICE");
    ensurePermission(manifest, "android.permission.FOREGROUND_SERVICE_SPECIAL_USE");
    ensurePermission(manifest, "android.permission.POST_NOTIFICATIONS");

    manifest.queries = manifest.queries || [{}];
    const queriesObj = manifest.queries[0] || (manifest.queries[0] = {});
    queriesObj.intent = queriesObj.intent || [];
    const hasTtsQuery = queriesObj.intent.some(
      (i) => i.action?.[0]?.$?.["android:name"] === "android.intent.action.TTS_SERVICE"
    );
    if (!hasTtsQuery) {
      queriesObj.intent.push({
        action: [{ $: { "android:name": "android.intent.action.TTS_SERVICE" } }],
      });
    }

    const app = manifest.application?.[0];
    if (app) {
      app.service = app.service || [];
      const hasService = app.service.some(
        (s) => s.$?.["android:name"] === SERVICE_NAME
      );
      if (!hasService) {
        app.service.push({
          $: {
            "android:name": SERVICE_NAME,
            "android:enabled": "true",
            "android:exported": "false",
            "android:foregroundServiceType": "specialUse",
          },
          property: [
            {
              $: {
                "android:name": "android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE",
                "android:value":
                  "Displays floating vocabulary flashcards on the home screen wallpaper and pauses automatically when leaving the home screen.",
              },
            },
          ],
        });
      }
    }
    return cfg;
  });

  config = withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    const pkg = cfg.android?.package || "com.aijsmobile.app";
    const importLine = `import ${pkg}.overlay.HomeWordOverlayPackage`;

    if (!contents.includes(importLine)) {
      contents = contents.replace(
        /(package\s+[^\n]+\n)/,
        `$1\n${importLine}\n`
      );
    }

    if (!contents.includes("HomeWordOverlayPackage()")) {
      if (contents.includes("PackageList(this).packages.apply {")) {
        contents = contents.replace(
          "PackageList(this).packages.apply {",
          "PackageList(this).packages.apply {\n              add(HomeWordOverlayPackage())"
        );
      } else if (contents.includes("PackageList(this).packages")) {
        contents = contents.replace(
          "PackageList(this).packages",
          "PackageList(this).packages.apply { add(HomeWordOverlayPackage()) }"
        );
      }
    }

    cfg.modResults.contents = contents;
    return cfg;
  });

  config = withDangerousMod(config, [
    "android",
    async (cfg) => {
      const pkg = cfg.android?.package || "com.aijsmobile.app";
      const pkgPath = pkg.replace(/\./g, "/");
      const srcDir = path.join(cfg.modRequest.projectRoot, "plugins", "android-overlay");
      const destDir = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        pkgPath,
        "overlay"
      );

      fs.mkdirSync(destDir, { recursive: true });
      for (const file of [
        "HomeWordOverlayService.kt",
        "HomeWordOverlayModule.kt",
        "HomeWordOverlayPackage.kt",
      ]) {
        let code = fs.readFileSync(path.join(srcDir, file), "utf8");
        code = code.replace(/^package com\.aijsmobile\.app\.overlay/m, `package ${pkg}.overlay`);
        fs.writeFileSync(path.join(destDir, file), code, "utf8");
      }

      const bgSrc = path.join(srcDir, "unlock_bg.jpg");
      if (fs.existsSync(bgSrc)) {
        const resDir = path.join(
          cfg.modRequest.platformProjectRoot,
          "app",
          "src",
          "main",
          "res",
          "drawable-nodpi"
        );
        fs.mkdirSync(resDir, { recursive: true });
        fs.copyFileSync(bgSrc, path.join(resDir, "unlock_bg.jpg"));
      }
      return cfg;
    },
  ]);

  return config;
};

module.exports = withHomeWordOverlay;
