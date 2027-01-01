import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val hasGoogleServices = file("google-services.json").exists()
if (hasGoogleServices) {
    apply(plugin = "com.google.gms.google-services")
}

// The key that signs the published app. It stays on the computer of the project's owner, outside the project folder.
// Without it the app is built with Android's ordinary test key, which cannot update the published one.
val sosKey = Properties().apply {
    val file = rootDir.resolve("../../SOS-KEY/sos-key.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    namespace = "com.sos010.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sos010.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 152
        versionName = "1.0.151"
        buildConfigField("String", "SOS_START_URL", "\"https://sos010.com/videos.html?shell=151\"")
        buildConfigField("boolean", "HAS_FCM", hasGoogleServices.toString())
        buildConfigField("boolean", "SECURE_CALL_FAST_VERIFIER", "true")
        // F6J-R1: native security stack is always compiled; dark rollout = limited install + no WebView migration entry yet
        buildConfigField("boolean", "F6J_ROLLOUT_CANDIDATE", "true")
        // Phones only. Without the emulator libraries the file is a third of the size.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (sosKey.containsKey("storePassword")) {
            create("upload") {
                storeFile = rootDir.resolve("../../SOS-KEY/sos.keystore")
                storePassword = sosKey.getProperty("storePassword")
                keyAlias = sosKey.getProperty("keyAlias")
                keyPassword = sosKey.getProperty("storePassword")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("debug")
        }
        getByName("release") {
            signingConfig = signingConfigs.findByName("upload") ?: signingConfigs.getByName("debug")
            isMinifyEnabled = false
        }
    }

    packaging { jniLibs { useLegacyPackaging = true } }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    testOptions {
        unitTests.all {
            it.jvmArgs("-Djava.library.path=${project.projectDir}/build/native")
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.activity:activity-ktx:1.9.1")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // Linked Devices — on-device CameraX + ML Kit QR (no remote frame upload)
    implementation("androidx.camera:camera-camera2:1.3.4")
    implementation("androidx.camera:camera-lifecycle:1.3.4")
    implementation("androidx.camera:camera-view:1.3.4")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")

    // P2P Native בשירות הרקע | HYPER CORE TECH
    implementation("io.github.webrtc-sdk:android:125.6422.06.1")
    implementation("fr.acinq.secp256k1:secp256k1-kmp-jni-android:0.15.0")
    implementation("fr.acinq.secp256k1:secp256k1-kmp-jvm:0.15.0")

    // FCM תמיד בקומפילציה; בלי google-services.json ההתראות מגיעות דרך Foreground + bridge
    implementation(platform("com.google.firebase:firebase-bom:33.1.2"))
    implementation("com.google.firebase:firebase-messaging-ktx")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")

    // F6G.1 — minimal androidTest (Espresso + ActivityScenario only)
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test:rules:1.6.1")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")
    androidTestImplementation("androidx.test:core-ktx:1.6.1")
}
