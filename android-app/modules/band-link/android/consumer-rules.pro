# From the proguard.txt inside xms-wearable-lib_1.4_release.aar
-keeppackagenames com.xiaomi.xms.wearable
-keep class com.xiaomi.xms.wearable.node.**{*;}
-keep class com.xiaomi.xms.wearable.message.**{*;}
-keep class com.xiaomi.xms.wearable.auth.**{*;}
-keep class com.xiaomi.xms.wearable.exception.**{*;}
-keep class com.xiaomi.xms.wearable.service.**{*;}
-keep class com.xiaomi.xms.wearable.notify.**{*;}
-keep class com.xiaomi.xms.wearable.Status{*;}
-keep class com.xiaomi.xms.wearable.tasks.Task{*;}
-keep class com.xiaomi.xms.wearable.tasks.OnFailureListener{*;}
-keep class com.xiaomi.xms.wearable.tasks.OnSuccessListener{*;}
-keep class com.xiaomi.xms.wearable.Wearable{*;}

# The SDK's own rules above leave its binder interfaces and helper classes open to renaming and
# removal. Keep the whole SDK and this module as they are: they are small, and a broken binder
# call only shows up at run time against Mi Fitness.
-keep class com.xiaomi.xms.wearable.** { *; }
-keep interface com.xiaomi.xms.wearable.** { *; }
-keep class com.bandmap.bandlink.** { *; }
-keepattributes Signature,InnerClasses,EnclosingMethod
