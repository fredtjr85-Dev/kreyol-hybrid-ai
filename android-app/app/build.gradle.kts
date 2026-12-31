plugins {
    id("com.android.application")
}

android {
    namespace = "com.baz.creole"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "com.baz.creole"
        minSdk = 24
        targetSdk = 35
        // Single source: repo-root version.json
        val bazVersionJson = file("../../version.json").readText()
        versionCode = Regex("\"code\"\\s*:\\s*(\\d+)").find(bazVersionJson)!!.groupValues[1].toInt()
        versionName = Regex("\"version\"\\s*:\\s*\"([^\"]+)\"").find(bazVersionJson)!!.groupValues[1]
        // 1.6.7 lean: no x86/x86_64 native libs in the shipped APK.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Phase 2 native Fatiman inference. Full (not -mobile) package: the
// flow_lm_main_kv_q4 graph needs MatMulNBits/contrib ops the reduced
// mobile build may strip. Zero-cost, Maven Central.
dependencies {
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.20.0")
}
