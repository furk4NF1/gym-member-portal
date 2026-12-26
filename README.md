# GYM — Üye ve Yönetici Portalı

Mevcut spor salonu HTML/CSS projesinin kayıt tutan sürümü. Siyah, koyu gri ve yeşil arayüz; Türkçe ekranlar; mevcut görseller. HTML, CSS, JavaScript, Node.js ve SQLite kullanır. İlave npm paketi veya ayrı veritabanı kurulumu gerekmez.

## Açmak için

1. Bilgisayarda **Node.js 24 veya üzeri** bulunmalı.
2. Proje klasöründeki **Baslat.cmd** dosyasına çift tıkla.
3. Site tarayıcıda **http://localhost:4310** adresinde açılır. Açılan sunucu penceresi açık kalmalıdır.
4. Tekrar açmak için aynı dosyaya çift tıklayabilirsin. GYM zaten çalışıyorsa ikinci sunucu açılmaz.

HTML dosyasını doğrudan çift tıklayarak açmak yeterli değildir. Giriş, kayıt ve başvurular için sunucunun çalışması gerekir. Docker, SQL Server veya PostgreSQL gerekmez. Bu site, C# SporSalonuTakip masaüstü uygulamasından ayrıdır.

## Yönetici ve üye hesabı

İlk açılışta **admin@gym.local** adresiyle bir yönetici oluşturulur. Rastgele oluşturulan ilk parola **data/admin-baslangic.txt** dosyasındadır. Bu dosyayı kendi bilgisayarında açıp bilgileri **Yönetici girişi** alanına yaz. İlk girişten sonra paneldeki **Parolam** sekmesinden değiştir; başlangıç dosyasındaki parola artık geçerli olmaz ve dosyayı silebilirsin. Yeniden başlatma mevcut parolayı sıfırlamaz.

Üyeler **Kayıt ol** ekranından hesap oluşturabilir. Bu ekran hiçbir zaman yönetici hesabı oluşturmaz. Yönetici ve üye verileri sunucuda kontrol edilir; tarayıcıda rol değiştirmek yetki vermez.

## Çalışan işlemler

- Üye kaydı, üye/yönetici girişi, çıkış ve parola değiştirme.
- Üyenin kendi profilini düzenlemesi, üyelik planına başvurması.
- Antrenör profilleri, tercih edilen tarihle seans başvurusu.
- Eğitim rehberleri ve workshop başvuruları; başvuru durumunu filtreleme ve iptal.
- Yönetici panelinde üye arama, hesabı askıya alma/etkinleştirme, üyelik ve ders başvurularını onaylama/reddetme/iptal.
- İletişim formundan gelen mesajları panelde okuma ve okundu işaretleme.
- Yönetici tarafından adres, telefon, e-posta, saatler ve sosyal bağlantıları düzenleme.
- Kafeterya menü detayları, büyütülebilen galeri, mobil menü ve erişilebilir detay pencereleri.

Üyelikler yönetici tarafından etkinleştirilir ve iptal edilir; bu sürümde otomatik aylık süre sonu veya tahsilat yoktur. Fiyatlar proje örneğidir. Başvuruların onayı ödeme anlamına gelmez. Seans günü tercihtir; kesin saat ayrıca salonla planlanır. Video dosyası verilmediği için eski boş oynatma düğmeleri okuma rehberlerine dönüştürüldü. İletişim formu mesajı veritabanına kaydeder, e-posta göndermez. E-posta ile parola sıfırlama bulunmaz.

## Dosyalar ve kod akışı

```text
public/                 Tarayıcıya gönderilen sayfalar, stiller, görseller
  home.html             Ana sayfa
  Education.html        Eğitimler ve rehberler
  Antrenör.html         Antrenörler
  Services.html         Kafeterya ve galeri
  iletişim.html         İletişim formu
  kilit.html            Giriş ve kayıt
  member.html           Üye paneli
  admin.html            Yönetici paneli
  site.css / site.js    Ortak görünüm, menü, alt bilgi ve detay penceresi
  public.js             Herkese açık sayfalardaki etkileşimler
  account.css           Giriş ve panel stilleri
  account.js            Üye ve yönetici ekranlarının davranışları
  api.js                Sunucu istekleri ve oturum bilgisi
server.mjs              Yerel HTTP sunucusu ve dosya sunumu
server/routes.mjs       İsteklerin doğrulanması ve işlemler
server/database.mjs     Tablolar ve veritabanı bağlantısı
server/security.mjs     Parola, oturum, yetki ve istek doğrulaması
server/catalog.mjs      Antrenör, eğitim, atölye ve plan içerikleri
scripts/                İlk yönetici hesabı ve başlatma yardımcıları
tests/                  İşlev ve bağlantı kontrolleri
data/                   Yerel veritabanı ve ilk giriş dosyası (özel)
```

Örnek: üye **Başvuru gönder** düğmesine basınca `account.js`, `api.js` aracılığıyla sunucuya istek yollar. Sunucu oturumu, üyenin yetkisini ve alanları doğrular. `routes.mjs` kaydı SQLite'a yazar; üye paneli güncel listeyi getirir. Yönetici onayı da aynı kayıt üzerinde durum değiştirir.

## Komut satırı ve kontroller

```text
npm run init-admin
npm start
npm test
```

Varsayılan adres yalnızca bu bilgisayarda erişilebilen `localhost:4310` adresidir. `PORT` ve `GYM_DATA_DIR` ortam değişkenleriyle bağlantı noktası ve veri klasörü değiştirilebilir. Testler ayrı geçici veritabanlarında çalışır; gerçek üye kayıtlarını değiştirmez.

13 otomatik kontrol; üyelik/ders akışları, hesap ayrımı, yönetici yetkisi, CSRF kontrolü, parola değişiminde oturum iptali, kalıcı kayıtlar ve sayfa bağlantılarını kapsar. Tarayıcıda örnek hesaplarla kayıt, üyelik/ders başvurusu ve yönetici onayı ayrıca kontrol edildi.

## Verileri koruma ve paylaşma

`data/` gerçek üye verilerini ve başlangıç parolasını içerir, webden sunulmaz ve Git tarafından yok sayılır. GitHub'a kaynak kodu yüklerken bu klasörü veya `.tmp/` test klasörünü ekleme. Yedek almak için önce sunucuyu kapatıp `data/` klasörünü kopyala. Veritabanı dosyasını silmek kayıtları kaybettirir.

Bu sürüm yerel ders/proje gösterimi içindir. İnternete yayınlama yapılmadı. Canlı kullanıma geçerken HTTPS, barındırma, e-posta doğrulaması, hesap kurtarma ve veri saklama süreçleri ayrıca kurulmalıdır.

Orijinal HTML/CSS dosyaları ve görseller, masaüstündeki proje klasöründe onceki-surum-20261226 altında korunmuştur. Güncel sayfalar public/ klasöründedir.
