// The plugin's Android library. Tauri adds it to the app's Gradle build (see ../build.rs), and
// Android merges its code, manifest, native libraries and assets into the app.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.looptone"
    compileSdk = 36

    defaultConfig {
        minSdk = 24
        // Keeps the classes Tauri and Android find by name (proguard-rules.pro).
        consumerProguardFiles("proguard-rules.pro")
    }

    // The UI build, which scripts/tauri.ts puts here before Gradle runs and ServerPlugin unpacks on
    // the phone.
    sourceSets["main"].assets.srcDir("prebuilt/assets")

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
        // NewPipeExtractor v0.27.2 may carry newer Kotlin stdlib metadata than Tauri's Kotlin 2.2 compiler.
        freeCompilerArgs.add("-Xskip-metadata-version-check")
    }
}

configurations.all {
    resolutionStrategy.force(
        "org.jetbrains.kotlin:kotlin-stdlib:2.2.0",
        "org.jetbrains.kotlin:kotlin-stdlib-common:2.2.0",
        "org.jetbrains.kotlin:kotlin-stdlib-jdk7:2.2.0",
        "org.jetbrains.kotlin:kotlin-stdlib-jdk8:2.2.0",
    )
}

dependencies {
    // Tauri's Android API: Plugin, Invoke, the annotations.
    implementation(project(":tauri-android"))
    // Python, yt-dlp and QuickJS for Android.
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    // NewPipeExtractor (~1 MB JAR, runs on Android ART with no extra JVM) as an extra YouTube stream fallback.
    implementation("com.github.TeamNewPipe:NewPipeExtractor:v0.27.2") {
        // Prevent NewPipeExtractor from pulling kotlin-stdlib 2.5.0, which breaks Tauri's Kotlin 2.2 compiler.
        exclude(group = "org.jetbrains.kotlin", module = "kotlin-stdlib")
        exclude(group = "org.jetbrains.kotlin", module = "kotlin-stdlib-jdk7")
        exclude(group = "org.jetbrains.kotlin", module = "kotlin-stdlib-jdk8")
    }
    // The media notification and lock screen controls (PlaybackService).
    implementation("androidx.media:media:1.7.0")
    // ContextCompat.registerReceiver and NotificationCompat.
    implementation("androidx.core:core:1.13.1")
    // The parent of the app's theme (res/values/splash.xml), as in Tauri's Android project.
    implementation("com.google.android.material:material:1.12.0")
}
