plugins {
    id("com.android.application")
}

// Release-Signatur (optional): Wird nur verwendet, wenn die Umgebungsvariablen gesetzt sind.
// Ohne sie entsteht wie bisher nur die Debug-APK.
val ksFile = System.getenv("CHARTSEE_KEYSTORE")?.let { file(it) }
val hasReleaseKey = ksFile != null && ksFile.exists() &&
        !System.getenv("CHARTSEE_KEYSTORE_PASSWORD").isNullOrEmpty() &&
        !System.getenv("CHARTSEE_KEY_ALIAS").isNullOrEmpty()

android {
    namespace = "app.tradsee"
    compileSdk = 34

    defaultConfig {
        applicationId = "app.tradsee"
        minSdk = 24
        targetSdk = 34
        versionCode = 59
        versionName = "1.59"
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = ksFile
                storePassword = System.getenv("CHARTSEE_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("CHARTSEE_KEY_ALIAS")
                keyPassword = System.getenv("CHARTSEE_KEY_PASSWORD") ?: System.getenv("CHARTSEE_KEYSTORE_PASSWORD")
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isDebuggable = false
            if (hasReleaseKey) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
