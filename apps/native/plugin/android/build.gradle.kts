// The plugin's Android library. Tauri adds it to the app's Gradle build (see ../build.rs), and
// Android merges its code, manifest, native libraries and assets into the app.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import groovy.json.JsonSlurper

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

 // Optional reviewed development client config. Read local file only when explicitly selected.
 val notificationConfigPath = providers.environmentVariable("MELODELLI_FCM_ANDROID_CONFIG").orNull
 val notificationConfig = notificationConfigPath?.let { path ->
     val root = JsonSlurper().parse(file(path)) as Map<*, *>
     val project = root["project_info"] as Map<*, *>
     val clients = root["client"] as List<*>
     val client = clients.map { it as Map<*, *> }.single {
         val info = it["client_info"] as Map<*, *>
         (info["android_client_info"] as Map<*, *>)["package_name"] == "app.melodelli.desktop"
     }
     val info = client["client_info"] as Map<*, *>
     val sender = project["project_number"] as String
     val appId = info["mobilesdk_app_id"] as String
     val apiKey = ((client["api_key"] as List<*>).first() as Map<*, *>)["current_key"] as String
     val projectId = project["project_id"] as String
     require(sender.matches(Regex("[0-9]{5,20}")) && appId.startsWith("1:$sender:android:") && appId.matches(Regex("1:[0-9]+:android:[a-fA-F0-9]{8,64}")) && apiKey.matches(Regex("AIza[A-Za-z0-9_-]{20,60}")) && projectId.matches(Regex("[a-z][a-z0-9-]{4,29}"))) { "Invalid public Firebase Android app configuration" }
     mapOf("google_app_id" to appId, "gcm_defaultSenderId" to sender, "google_api_key" to apiKey, "project_id" to projectId)
 }
 val notificationEnabled = notificationConfig != null

android {
    namespace = "app.looptone"
    compileSdk = 36

    // AGP disables generated resValue resources by default; only the configured FCM variant needs them.
    buildFeatures { resValues = notificationEnabled }

    defaultConfig {
        minSdk = 24
        manifestPlaceholders["announcementFcmEnabled"] = notificationEnabled.toString()
        notificationConfig?.forEach { (name,value) -> resValue("string",name,value) }
        // Keeps the classes Tauri and Android find by name (proguard-rules.pro).
        consumerProguardFiles("proguard-rules.pro")
    }

    // The UI build, which scripts/tauri.ts puts here before Gradle runs and ServerPlugin unpacks on
    // the phone.
    sourceSets["main"].assets.srcDir("prebuilt/assets")
    sourceSets["main"].java.srcDir(if (notificationEnabled) "src/fcm/java" else "src/noFcm/java")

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
    if (notificationEnabled) implementation("com.google.firebase:firebase-messaging:26.0.3")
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
