# PortShip

Web tabanlı, tek oyunculu 3D low-poly armatörlük ve liman yanaşma oyunu.

## Özellikler
- **WebGPU + WebGL 2 Yedekli 3D Motor:** `three/webgpu` (`WebGPURenderer` + `await renderer.init()`) ve tamamen TSL (Three Shading Language) ile yazılmış 4 bileşenli Gerstner dalgalı deniz, derinliğe göre renk, köpük, dümen suyu ve dalgayla kırılan düzlemsel yansıma.
- **Özel Gemi Fiziği:** 8 noktadan dalga örnekleme, sabit `1/60 sn` fizik adımı, ataletli hızlanma/frenleme, dönüşte yana kayma ve yatma, geri giderken ters dümen etkisi, yük ağırlığına göre gömülme ve hantallaşma.
- **Liman Manevraları:** Elle giriş/çıkış, çarpışma/hasar, süre sınırı, 1–3 yıldız puanlama ve römorkör desteği.
- **Ticaret ve Filo Yönetimi:** 12 dünya limanı, karadan geçmeyen deniz rotaları, 3 gemi sınıfı (Eski Şilep, Standart, Modern), süreli yük sözleşmeleri, yakıt/tamir, banka kredisi, sigorta, itibar çarpanı, iflas kuralları, Yarış (180 gün) ve Serbest modlar.
- **Deniz Olayları:** Fırtına, buzdağı (yalnızca kuzey rotası), kazazede, resif/dar boğaz ve motor arızası — elle oynama veya önceden hesaplanmış otomatik sonuç seçeneği.
- **Web Audio Ses Sentezi:** Dalga, motor, korna (`H`), martı ve sade deniz müziği + ses kapatma düğmesi.
- **İki Dil ve Yerel Kayıt:** Türkçe / İngilizce (`src/i18n/`), otomatik `localStorage` kaydı, `.json` dışa/içe aktarma.

## Kurulum

Gereksinimler: **Node.js 20+** ve **npm**.

```bash
npm install
```

## Çalıştırma

Geliştirme sunucusu:

```bash
npm run dev
```

Tarayıcıda `http://127.0.0.1:5173` adresini açın. WebGL 2 yedeğini zorla test etmek için `http://127.0.0.1:5173/?webgl=1` adresini kullanabilirsiniz.

Birim testleri (ekonomi, rota, olaylar ve 180 günlük Yarış simülasyonu):

```bash
npm test
```

## Yayınlama (Production Build)

```bash
npm run build
```

Derlenmiş statik dosyalar `dist/` klasöründe oluşur. `dist/` klasörünü herhangi bir statik sunucuya (GitHub Pages, Netlify, Vercel, Nginx, Apache) yükleyerek yayınlayabilirsiniz. Yerelde derlenmiş sürümü önizlemek için:

```bash
npm run preview
```

## Kontroller
- **W / S**: Gaz ileri / geri
- **A / D**: Dümen
- **Sağ tuşla sürükle**: Kamerayı döndür / eğ
- **Fare tekerleği**: Zoom
- **C**: Kamera modu (İzometrik / Kuş Bakışı / Gemi Arkası)
- **Boşluk**: Kamerayı gemiye döndür (Motor arızası mini oyununda: Onar)
- **H**: Gemi kornası
- **Esc**: Durdur menüsü
