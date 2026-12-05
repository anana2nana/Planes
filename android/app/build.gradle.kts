plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "es.nitakitos.puente"
    compileSdk = 36

    defaultConfig {
        applicationId = "es.nitakitos.puente"
        minSdk = 28
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    // Firma propia (la misma siempre, para que las nuevas versiones se instalen encima).
    // El repo es privado y la app no guarda secretos: el token de cada uno vive solo en su móvil.
    signingConfigs {
        create("puente") {
            storeFile = file("../puente.keystore")
            storePassword = "nitakitos-puente"
            keyAlias = "puente"
            keyPassword = "nitakitos-puente"
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("puente")
        }
        debug {
            signingConfig = signingConfigs.getByName("puente")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("androidx.work:work-runtime-ktx:2.11.2")
    implementation("androidx.activity:activity-ktx:1.12.4")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
}
