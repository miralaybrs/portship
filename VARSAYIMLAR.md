# Varsayımlar (PortShip)

Bu belge, `PortShip-antigravity.md` içinde açıkça belirtilmeyen ayrıntılar için seçilen en sade ve tutarlı çözümleri kaydeder.

## 1. Renderer ve Grafik
- `WebGPURenderer` varsayılan olarak WebGPU dener; tarayıcıda WebGPU yoksa veya URL'de `?webgl=1` parametresi verilirse otomatik olarak WebGL 2 yedeğine düşer.
- Özel gökyüzü ve deniz efektlerinin tamamı `three/tsl` düğümleriyle yazılmıştır; `ShaderMaterial` / GLSL kullanılmaz.
- Düşük kalitede düzlemsel yansıma (`reflector`) kapalıdır ve yalnızca gökyüzü Fresnel yansıması kullanılır; Orta ve Yüksek kalitede düşük çözünürlüklü dalgayla kırılan `reflector` aktiftir.

## 2. Gemi Fiziği ve Dalgalar
- Deniz 4 bileşenli Gerstner dalgası kullanır; CPU (`src/world/waves.ts`) ve GPU (`src/world/ocean.ts`) aynı dalga parametreleri ve matematiksel formülü paylaşır.
- Gemi gövdesinde 8 noktadan (baş-iskele, baş-sancak, orta-iskele, orta-sancak, kıç-iskele, kıç-sancak, baş uç, kıç uç) dalga yüksekliği okunarak yükselme, baş-kıç ve yatma hesaplanır.
- Fizik `1/60` saniye sabit zaman adımıyla çalışır; kare gecikmesi 0,1 sn ile sınırlandırılır.

## 3. Liman ve Yanaşma
- Yanaşma başarısında geminin hedef alan içinde, rıhtıma `±10°` paralel (baş veya kıç yönü fark etmeksizin) ve `0,5 knot` hızın altında 1,5 saniye sabit durması gerekir; bu sayede hedeften hızla geçerken yanlış pozitif oluşmaz.
- Her liman, kendi liman kimliğinden üretilen deterministik tohumla hafifçe farklılaştırılmış düşük poligonlu ada, çam ağacı ve konteyner yerleşimi kullanır.

## 4. Ticaret, Rota ve Ekonomi
- 12 liman arası deniz rotaları açık deniz ara noktalarından oluşan bir grafik (`src/data/ports.ts`) üzerinde Dijkstra en kısa yol algoritmasıyla hesaplanır; rotalar karadan geçmez ve mesafeler haversine (deniz mili) ile bulunur.
- Oyun başında oyuncu 2.000.000 $ nakit ile İstanbul'da başlar ve ilk gemisini Gemi Brokeri Vera Stone'dan (peşin veya yeni gemiyi teminat göstererek krediyle) satın alır.
- Aylık kredi faizi (%1) ve sigorta primi (gemi fiyatının %0,1'i) her 30 oyun gününde bir tahsil edilir.
- Yük teklifleri her liman varışında veya "Teklifleri Yenile" düğmesiyle güncellenir.

## 5. Deniz Olayları, Ses ve Kayıt
- Sefer başlarken olay sayısı (0/1/2), olay türleri ve her olayın "Otomatiğe bırak" sonucu deterministik PRNG ile önceden hesaplanıp kayıt durumuna yazılır; sayfa yenilemek sonucu değiştirmez.
- Elle oynanan olay sahnelerinde "Yarıda Bırak" seçeneği veya sahnenin tamamlanamaması başarısızlık olarak kaydedilir.
- Sesler tamamen tarayıcı içi Web Audio API ile sentezlenir (dış ses dosyası yoktur); ilk kullanıcı etkileşiminde (tıklama/tuş) ses bağlamı etkinleşir.
- Manevra sahnesinde sayfa yenilenirse `pendingManeuver` kaydı korunur ve oyuncu manevraya liman giriş/çıkış başlangıcından devam eder; oyun kapalıyken zaman akmaz.
