# Release builds shrink the app's code. Tauri finds ServerPlugin by name, Android starts the
# service by name and the page calls MediaBridge by name, so all of our classes stay as they are.
-keep class app.looptone.** { *; }

# youtubedl-android unpacks Python with commons-compress, whose zip reader creates its extra-field
# classes by reflection: shrunk, they lose the constructor it calls and yt-dlp can't be unpacked
# ("class … is not a concrete class").
-keep class com.yausername.** { *; }
-keep class org.apache.commons.compress.archivers.zip.** { *; }
-dontwarn org.apache.commons.compress.**
-dontwarn com.fasterxml.jackson.**
-dontwarn org.tukaani.xz.**
-dontwarn org.brotli.dec.**
-dontwarn com.github.luben.zstd.**
-dontwarn org.objectweb.asm.**

# NewPipeExtractor parses YouTube with reflection-heavy libraries (Rhino for signature/n-param
# deobfuscation, protobuf for some requests). Keep them and suppress desktop-only JDK warnings.
-keep class org.schabi.newpipe.extractor.** { *; }
-keep class org.mozilla.javascript.** { *; }
-keep class org.mozilla.classfile.ClassFileWriter
-keep class com.google.protobuf.** { *; }
-keep class org.ocpsoft.prettytime.i18n.** { *; }
-dontwarn org.schabi.newpipe.**
-dontwarn org.mozilla.javascript.**
-dontwarn org.mozilla.classfile.**
-dontwarn javax.script.**
-dontwarn java.beans.**
-dontwarn jdk.dynalink.**
-dontwarn com.google.re2j.**
-dontwarn org.jspecify.**
-dontwarn javax.annotation.**
-dontwarn edu.umd.cs.findbugs.annotations.**
-dontwarn org.jsoup.**
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
