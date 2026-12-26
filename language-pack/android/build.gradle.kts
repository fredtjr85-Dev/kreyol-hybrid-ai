// BAZ Haitian Creole (ht-HT) Language Pack — Android (Gradle Kotlin DSL)
plugins {
    id("com.android.library")
    kotlin("android")
    kotlin("plugin.serialization") version "2.0.21"
}

android {
    namespace = "com.baz.creole"
    compileSdk = 35

    defaultConfig {
        minSdk = 24
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")

    // Cloud-first API client (Groq whisper-large-v3 STT + BAZ chat + optional MMS-TTS WAV)
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // Optional on-device runtime for exported ONNX TTS/STT models (uncomment when bundling .onnx)
    // implementation("com.microsoft.onnxruntime:onnxruntime-android:1.20.0")
}
