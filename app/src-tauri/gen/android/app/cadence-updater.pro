# The updater plugin is loaded by name from Rust and its args are filled in
# by reflection, so R8 must not rename or strip them.
-keep class com.cadence.desk.UpdaterPlugin { *; }
-keep class com.cadence.desk.UrlArgs { *; }
-keep class com.cadence.desk.DownloadArgs { *; }
-keep class com.cadence.desk.NameArgs { *; }
-keep class com.cadence.desk.WidgetPlugin { *; }
-keep class com.cadence.desk.WidgetData { *; }
-keep class com.cadence.desk.TodayWidget { *; }
-keep class com.cadence.desk.TodayWidgetService { *; }
