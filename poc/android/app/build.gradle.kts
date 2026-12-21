import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The APK must be signed with the same certificate as the band .rpk (../make-keys.sh),
// otherwise Mi Fitness refuses to relay messages between them.
val keystoreProps = Properties().apply {
    val f = rootProject.file("../signing/keystore.properties")
    require(f.exists()) { "Run poc/make-keys.sh first: ${f.path} is missing" }
    f.inputStream().use { load(it) }
}

android {
    namespace = "com.bandmap.poc"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bandmap.poc" // must equal the band manifest's "package"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    signingConfigs {
        create("shared") {
            storeFile = file(keystoreProps.getProperty("storeFile"))
            storePassword = keystoreProps.getProperty("storePassword")
            keyAlias = keystoreProps.getProperty("keyAlias")
            keyPassword = keystoreProps.getProperty("keyPassword")
            storeType = "pkcs12"
        }
    }

    buildTypes {
        debug { signingConfig = signingConfigs.getByName("shared") }
        release {
            signingConfig = signingConfigs.getByName("shared")
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation(files("libs/xms-wearable-lib_1.4_release.aar"))
}
