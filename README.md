# مرسال

برنامج مراسلة مو فوري: الرسالة بتاخد وقتها حسب المسافة الحقيقية بين المرسل والمستقبل وحسب وسيلة النقل. ويب وأندرويد، على نفس الخادم.

- الموقع: https://vocuslocus.github.io/mersal/
- تطبيق أندرويد: [`docs/mersal.apk`](docs/mersal.apk)

## الملفات

| المجلد | شو فيه |
| --- | --- |
| `docs/` | الموقع (HTML/JS بدون بناء)، وينشره GitHub Pages. التطبيق بيستعمل نفس الملفات |
| `docs/route.js` | الوسائل وسرعاتها، وحساب الطريق بالبر والبحر والجو |
| `db/001_schema.sql` | جداول ودوال Supabase. الخادم وحده بيقرر إيمتى توصل الرسالة |
| `android/` | غلاف WebView مع الموقع الجغرافي وإشعارات الوصول |
| `test/` | الاختبارات |

## التجربة محلياً

```sh
node test/route.test.js
# بدها Postgres محلي فيه pgcrypto بمخطط extensions، ودورين anon و authenticated، و db/001_schema.sql محمّل
PGDATABASE=m node test/dev-server.js 8123
PGDATABASE=m node test/e2e.js
```

## بناء التطبيق

```sh
cd android
gradle assembleRelease -PmersalStore=/path/mersal.jks -PmersalPass=...
cp app/build/outputs/apk/release/app-release.apk ../docs/mersal.apk
```

كل تحديث لازم ينبنى بنفس ملف المفتاح مع `versionCode` أكبر، وإلا أندرويد بيرفض يحدّث النسخة المركّبة. المفتاح مو موجود بالمستودع.

## مصادر

الخريطة من Mapbox و OpenStreetMap، والمدن والخريطة الاحتياطية (بدون نت) من Natural Earth (ملكية عامة). مكتبة Mapbox GL JS برخصة Mapbox وبتحتاج مفتاح Mapbox عام بملف `docs/config.js`. d3 و topojson-client برخصة ISC. الخطوط Lalezar و Aref Ruqaa و IBM Plex Sans Arabic برخصة OFL.

## الدخول بـ Google

`db/004_google.sql`. الزر بيظهر لحالو لما يتفعّل مزوّد Google بـ Supabase:

1. Google Cloud: عميل OAuth نوع Web application، و Authorized redirect URI: `https://gusbybjwdgemxwguyfqs.supabase.co/auth/v1/callback`
2. Supabase، Authentication، Sign In / Providers، Google: حط الـ Client ID والـ Client Secret (السر هون بس، مو بالكود).
3. Supabase، Authentication، URL Configuration: Site URL هو `https://vocuslocus.github.io/mersal/`، و Redirect URLs فيها هالعنوان و `app.mersal://auth`

الفحص: `test/google.sql`. قاعدة التجربة بدها `test/local.sql` قبل ملفات `db/`.

## الأدمن

`db/003_admin.sql` بيضيف صفحة `#admin`: أرقام عامة، إيقاف حساب، وإصدار رمز استرجاع، بدون محتوى الرسائل. أول أدمن بيتعيّن من SQL Editor: `update app.users set admin = true where handle = '...';`. الفحص: `test/admin.sql`.

## المكان والمكافآت

الرسالة يلي انبعتت ما بتنلغى. استرجاع كلمة السر برمز بيطلع مرة وحدة عند التسجيل، والخادم بيحفظ بصمتو بس.

مكان المستخدم بيجي من GPS الجهاز بس، وبينحفظ مقرّب لحوالي 10 كم. الطوابع والرتب والمهمة الأسبوعية بينحسبوا بالخادم (`db/002_rewards.sql`، بعد `db/001_schema.sql`)، وشكلهم بـ `docs/album.js`. فحصهم: `psql -v ON_ERROR_STOP=1 -f test/rewards.sql`.
