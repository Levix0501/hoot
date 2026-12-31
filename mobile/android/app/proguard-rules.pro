# UniFFI and its JNA native bindings.
-keep class dev.hootcode.mobile.uniffi.** { *; }
-keep class uniffi.hoot_mobile_core.** { *; }
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}
-dontwarn java.awt.**
