# Bluebox Cloud Phone ProGuard / R8 rules
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt

-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.blueboxphone.app.core.**$$serializer { *; }
-keepclassmembers class com.blueboxphone.app.core.** {
    *** Companion;
}
-keepclasseswithmembers class com.blueboxphone.app.core.** {
    kotlinx.serialization.KSerializer serializer(...);
}
