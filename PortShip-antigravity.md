# PortShip: Geliştirme Görevi

## 0. Ajan için çalışma kuralları

- Bu dosyadaki oyunu sıfırdan geliştir. Aşama 1'den 4'e **sırayla** ilerle.
- Her aşamanın sonunda projeyi çalıştır, "Bitti sayılır" maddelerini kontrol et, hataları düzelt, sonra devam et.
- Aşama 5 ve 6'yı ayrıca istenmeden yapma.
- Belirsiz bir şey olursa en basit çözümü seç ve `VARSAYIMLAR.md` dosyasına yaz.
- Kontrol edemediğin bir maddeyi (örneğin gerçek cihazda fps) "yapıldı" diye bildirme.
- Tüm isim, grafik, ses ve metinler özgün olacak. Başka bir oyunun varlıklarını kullanma.
- Tüm sayılar başlangıç değeridir; hepsi `src/data/balance.ts` içinde dursun.

## 1. Oyun özeti

PortShip, web tabanlı, tek oyunculu bir armatörlük oyunu. Oyuncu şirket adını girer, gemi alır, limanlar arasında yük taşır, yanaşmayı elle yapar ve şirketini büyütür.

Döngü: yük seç → yakıt ve tamir → limandan çık → haritada seyir ve olaylar → yanaş → ödeme al → filoyu büyüt.

## 2. Teknoloji

- Vite + TypeScript, three.js (güncel kararlı sürüm, `package.json` içinde sabitlenmiş).
- `three/webgpu` içindeki `WebGPURenderer`; `await renderer.init()` kullan. WebGPU yoksa WebGL 2'ye düşmeli.
- Özel efektler TSL ile yazılacak; `ShaderMaterial` / GLSL kullanma. API'leri güncel three.js dokümanından doğrula.
- Fizik kütüphanesi yok; gemi ve dalga fiziği kendi kodumuz.
- Menüler HTML/CSS. Modeller kodla üretilen low poly geometriler; dış model ve doku yok.
- Sesler Web Audio ile üretilsin: dalga, motor, korna, martı, sade bir müzik. Ses kapatma düğmesi olsun.
- Önce PC (klavye, fare).

```
src/
  core/      oyun döngüsü, durum, rastgele sayı
  world/     deniz, gökyüzü, liman, kamera
  ship/      model, fizik, kontrol
  economy/   yük, para, kredi, itibar
  voyage/    harita, olaylar
  ui/        ekranlar, HUD
  save/      kayıt arayüzü ve yerel uygulama
  data/      balance.ts, ports.ts, ships.ts
  i18n/      tr.json, en.json
```

## 3. Görsel stil

Canlı, sıcak low poly. Zemin sakin, oynanan nesneler sıcak renkli.

| Kullanım | Renk |
|---|---|
| Deniz / derin su | `#3AA6A8` / `#0F6F86` |
| Gökyüzü ufku | `#F8DCB0` |
| Kumsal, iskele | `#E3CDA6` |
| Ada / çam | `#A9C774` / `#3D7F4F` |
| Kaptan köşkü | `#E3AE36` |
| Gemi gövdesi | `#24406B` |
| Vinç, çatı | `#D46A3D` |
| Yazı / menü zemini | `#565360` / `#FFF5E2` |

## 4. Deniz, gemi ve kamera

**Deniz:** 3-4 Gerstner dalgası; derinliğe göre renk; gövde ve iskele çevresinde köpük; dümen suyu; güneş parıltısı; gemi, vinç ve iskelenin dalgayla kırılan yansıması. Dalga formülü CPU ve GPU'da aynı sonucu vermeli.

**Gemi:** gövdede en az 6 noktadan dalga yüksekliği okunur (yükselme, yatma, baş kıç). Ataletli hızlanma ve durma, dönüşte yana kayma ve hafif yatma, geri giderken ters dümen etkisi. Yük arttıkça gemi suya gömülür ve hantallaşır. Fizik sabit zaman adımıyla (1/60 sn) çalışır.

**Kamera:** dar açılı perspektif (izometrik hava).

| Tuş | İşlev |
|---|---|
| W / S | Gaz ileri / geri |
| A / D | Dümen |
| Sağ tuşla sürükle | Döndür, eğ |
| Tekerlek | Zoom |
| C | İzometrik, kuş bakışı, gemi arkası |
| Boşluk | Kamerayı gemiye döndür |
| Esc | Durdur menüsü |

Kamera su altına inmez, zoom sınırlıdır, geçişler yumuşaktır.

**Performans:** hedef orta seviye PC'de 60 fps. Fps sayacı; Düşük / Orta / Yüksek ayarı; tekrar eden nesnelerde instancing; yansıma düşük çözünürlükte, "Düşük" ayarda yalnızca gökyüzü yansır.

## 5. Kurallar ve başlangıç değerleri

**Başlangıç:** 2.000.000 $, itibar çarpanı 1,0.

**Gemiler**

| Gemi | Fiyat | Kapasite | Tasarım hızı | Yakıt / gün | İşletme / gün |
|---|---|---|---|---|---|
| Eski şilep | 1.200.000 $ | 8.000 t | 12 knot | 22 t | 3.000 $ |
| Standart | 3.500.000 $ | 15.000 t | 14 knot | 30 t | 5.000 $ |
| Modern | 9.000.000 $ | 25.000 t | 16 knot | 40 t | 8.000 $ |

- Eski gemi %60, diğerleri %100 durumla satılır. Eski geminin arıza ihtimali iki kattır.
- Günlük yakıt = tablo değeri × (hız / tasarım hızı)³. Yakıt 500 $/t.
- Satış değeri = fiyat × durum oranı × 0,85.
- Her seferde durum %1 azalır. %1 tamir = fiyatın %0,2'si. Durum %20 altındaysa sefere çıkılamaz; %0 olursa gemi batar.

**Yükler:** her limanda 4-6 teklif; yük miktarı gemi kapasitesinin %60-100'ü. Navlun = ton × deniz mili × 0,014 $ × (0,85-1,15 rastgele). Tekliflerin %30'u süreli: %25 fazla öder; geç kalınırsa ödeme %50 düşer.

**Limanlar:** İstanbul, İzmir, Pire, Cenova, Rotterdam, New York, Santos, Cape Town, Dubai, Singapur, Şanghay, Sidney. Koordinatları ve deniz rotası ara noktalarını `ports.ts` içine yaz; rotalar karadan geçmesin. Mesafe rotadan hesaplansın. Liman ücreti 8.000 $.

**Liman giriş / çıkışı:** elle veya römorkör (15.000 $, fırtınada 2 katı; güvenli). Parası yetmeyen elle yanaşır.

- Yanaşma başarılı: hedef alanın içinde, rıhtıma ±10° paralel, hız 0,5 knot altı, süre 180 sn.
- Çıkış başarılı: 120 sn içinde çarpmadan çıkış kapısından geç.
- Hasar çarpma hızıyla artar. Süre dolarsa römorkör otomatik çağrılır ve ücreti yazılır.
- Yıldız: 1 başarı, 2 hasarsız, 3 hasarsız ve sürenin yarısından kısa.

**Kredi:** en fazla filo satış değerinin %50'si; aylık faiz %1. Gemi alırken kredi kullanılabilir (alınan gemi de teminata sayılır).

**Sigorta:** isteğe bağlı; aylık gemi fiyatının %0,1'i; batarsa güncel satış değerinin %70'ini öder.

**İflas:** kasa eksiye düşerse 7 oyun günü süre; kapatılamazsa oyun biter. Son gemi batarsa para (kredi dahil) eski şilebe yetiyorsa devam, yetmiyorsa iflas.

**Skor** = (kasa + gemilerin satış değeri − borçlar) × itibar çarpanı.

İtibar (0,8-1,5): zamanında teslimat +0,02; gecikme −0,04; hasarsız yanaşma +0,01; çarpma −0,03; yeni liman +0,02; kazazede kurtarma +0,05.

**Modlar:** Yarış (180 oyun günü, sonunda skor) ve Serbest (süresiz).

## 6. Seyir ve olaylar

Gemi dünya haritasında otomatik ilerler (1 oyun günü ≈ 2 sn, hızlandırılabilir). Oyuncu çıkıştan önce hızı seçer. Sefer başına olay sayısı: 0 (%45), 1 (%40), 2 (%15). Olayda zaman durur: **"Ben geçeyim"** veya **"Otomatiğe bırak"**.

| Olay | Elle | Otomatik sonuçları |
|---|---|---|
| Fırtına | Büyük dalgada 60 sn rotada kal | %50 sorunsuz, %30 +1-3 gün, %20 %5-15 hasar |
| Buzdağı (yalnız kuzey rotası) | Arasından geç | %60 +1 gün, %40 %10-20 hasar |
| Kazazede | Yanaşıp kurtar | %50 kurtarılır (+0,02), %50 kaçırılır |
| Resif / dar boğaz | Şamandıraları izle | %70 temiz, %30 %5-15 hasar |
| Motor arızası | Kısa zamanlama oyunu | %60 +1 gün, %40 +3 gün; tamir 20.000 $ |

Elle oynamada başarı bedelsizdir; başarısızlıkta hasar ve gecikme otomatikten ağır olabilir.

**Önemli:** otomatik sonuç, gösterilmeden önce hesaplanıp kaydedilir. Sayfa yenilemek sonucu değiştirmez. Elle oynanan sahne yarıda bırakılırsa başarısız sayılır.

## 7. Ekranlar, isimler, dil, kayıt

**Ekranlar:** ana menü (Devam et, Yeni oyun, Ayarlar), dünya haritası, liman ofisi (yük, yakıt, tamir), gemi brokeri, banka, liman sahnesi, sonuç ve skor ("Skorumu paylaş" metni panoya kopyalar).

**Öğretici:** ilk seferi Captain Milo adım adım anlatır; atlanabilir.

**Kişiler:** Captain Milo (öğretici), Vera Stone (broker), Victor Penn (banka), Nora Beacon (liman başkanı), Bruno (tamirci).

**Rakip firmalar (yalnızca skor tablosunda ve metinlerde):** Bluegale Lines, Coral Crest Shipping, Northlamp Cargo, Amber Tide Co.

**Dil:** Türkçe ve İngilizce; tüm metinler `i18n` dosyalarında. Sayı ve tarih biçimi dile uysun.

**Kayıt:** `SaveStore` arayüzü arkasında `localStorage`. Limana varış, yükleme, alım satım, her oyun günü ve olay kararında otomatik kayıt. Kayda sürüm numarası koy. Kaydı dosyaya indirme ve yükleme. Manevra sahnesinde yarıda çıkılırsa liman girişinden başla. Oyun kapalıyken zaman akmaz.

## 8. Aşamalar

### Aşama 1: Deniz, gemi, kamera
Gökyüzü, deniz, tek gemi, fizik, kamera, fps sayacı, kalite ayarı.
**Bitti sayılır:** gemi sürülüyor ve dalgayla hareket ediyor; yansıma ve dümen suyu görünüyor; kamera kontrolleri çalışıyor; WebGL 2 yedeğiyle de açılıyor; konsolda hata yok.

### Aşama 2: Liman ve yanaşma
İskele, vinç, konteyner, ada; çarpışma, hasar, süre, yıldız, römorkör.
**Bitti sayılır:** giriş ve çıkış oynanabiliyor; başarı ve başarısızlık doğru algılanıyor.

### Aşama 3: Ticaret döngüsü
Harita, limanlar, yük, yakıt, para, gemi alım satımı, otomatik kayıt.
**Bitti sayılır:** İstanbul'dan yük alıp başka limana teslim edip ödeme alınabiliyor; sayfa yenilenince oyun kaldığı yerden sürüyor.

### Aşama 4: Derinlik ve cila
Olaylar, tamir, kredi, sigorta, itibar, iflas, modlar, öğretici, ses, iki dil.
**Bitti sayılır:** bir Yarış oyunu baştan sona tamamlanabiliyor; ekonomi ve olay hesaplarının birim testleri geçiyor.

### Aşama 5 (istenince): PHP sunucu
PHP + MySQL/MariaDB (VPS), HTTPS, günlük yedek. Tablolar: oyuncular, kayıtlar, skorlar. Uçlar: oyuncu aç, kaydet, yükle, skor gönder ve listele. Kurtarma kodu, hazır sorgular, istek sınırı, isim ve küfür filtresi.

### Aşama 6 (istenince): Dokunmatik kontroller
Telefon ve tablet için yatay ekran; solda gaz, sağda dümen.

## 9. Teslim

`README.md` (kurulum, çalıştırma, yayınlama), `VARSAYIMLAR.md` ve her aşama sonunda kısa durum raporu: ne çalışıyor, ne test edilemedi, ne eksik.
