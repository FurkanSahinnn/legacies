# legacies kullanım rehberi

Bu rehber legacies'i günlük işte nasıl kullanacağını anlatır. Tüm seçenekler ve teknik ayrıntılar [README](../README.tr.md) dosyasında.

legacies dört iş yapar:
- **Hafıza:** Her projenin kararlarını, tuzaklarını ve nerede kaldığını o projenin `.legacies/` klasöründe tutar. Her oturum bu bilgiyle başlar. Git worktree'leri ana çalışma klasörünün hafızasını paylaşır.
- **Kod haritası (graphify):** Projenin kodunu tarayıp hangi fonksiyonun nerede olduğunu ve neyin neyi çağırdığını çıkarır. Kurulumla birlikte gelir, harita kendiliğinden oluşur ve güncel tutulur. Senin bir şey yapman gerekmez.
- **Paketler:** Projenin teknolojilerine uyan skill, ajan ve kuralları yalnızca o projede açar.
- **Korumalar:** `--no-verify` kullanımını ve koda yazılan sırları engeller. Lint ya da format ayarı değişecekse sana sorar.

## 1. Bilgisayarı hazırla (bir kez)

1. legacies'i kalıcı bir klasöre al: `git clone https://github.com/FurkanSahinnn/legacies.git ~/legacies` (Windows PowerShell'de hedef `$HOME\legacies`). Plugin oradan yüklendiği için klasörü sonradan taşıma ya da silme.
2. Klasörde kurulum programını çalıştır:
   - Windows: `.\install.cmd`
   - macOS / Linux: `sh install.sh`
3. Kurulum önce gereken programları denetler: Node 18+, git ve Claude Code veya OpenCode'dan en az biri. Eksik varsa nasıl kurulacağını gösterir ve hiçbir şeyi değiştirmeden durur.
4. "Şimdilik hiçbir projeye kurma" seçili gelir. Bu adım Claude varsa marketplace kaydını, terminaldeki `legacies` komutunu ve kod haritası motoru graphify'ı hazırlar (bir kez, ~140 MB, internetten indirilir). Hiçbir projeye kurulum yapılmaz.
5. Kutunun altında bir PATH komutu çıkarsa onu çalıştır ve yeni bir terminal aç.

## 2. Bir projeye kur (her proje için bir kez)

1. Terminalde projenin **kök klasörüne** git ve `legacies setup` çalıştır. Kurulum yalnız bu projeye yapılır; diğer projelerine dokunulmaz.
2. "Yalnız bu projede, yalnız bu bilgisayarda" önerilir. Projeye eklenen dosyalar git'ten gizlenir; commit'lenen hiçbir dosya değişmez.
3. Ek bileşenler listesi gelir: kodlama kuralları, `legacies` komutu, kuruluysa Codex ve OpenCode adaptörleri ve çoklu ajan düzeni (açarsan denge sorulur; bkz. 7. bölüm). Enter ile aç ya da kapat. Bitince en alttaki **[ Onaylıyorum ]** satırına gel (en üstteyken ↑ doğrudan oraya götürür), Enter'a bas. Hiçbir şey hemen değişmez: önce plan gösterilir ve onayın sorulur.
4. Plan gösterilir. Onay verince sırayla şunlar kurulur:
   - çekirdek,
   - kodlama kuralları,
   - Codex kuruluysa projenin Codex hook'ları,
   - OpenCode kuruluysa projenin OpenCode adaptörü.
5. Paket ekranı açılır; projede tespit edilen teknolojiler işaretli gelir. Tuşlar aynı: Enter aç ya da kapat, bitince en alttaki **[ Onaylıyorum ]**. Ayrıca `a` bir grubun hepsini açıp kapatır.
6. Kullandığın ajanı **aynı klasörde** aç. Claude Code'da `/legacies:onboard`, OpenCode'da `onboard` skill'i ya da ikisinde de "projeyi tanı" diyebilirsin. Proje bir kez incelenir ve hafızası kurulur.

> **Henüz kod yoksa:** önce klasörde `git init` çalıştır, kurulumdan sonra onboard yerine `/legacies:kickoff <fikrin>` yaz. İlk sürüm sorularla netleşir, teknoloji seninle seçilir, kararların nedeni hafızaya yazılır ve çalışan en küçük parça planlanır. Spec'te ve planda onayın beklenir.

> Claude Code'u projenin kök klasöründe açman gerekir. Üst ya da alt bir klasörde açılan oturum legacies'i görmez.

## 3. Kendiliğinden olanlar

Bunlar için bir şey yapman gerekmez:

| Ne zaman | legacies ne yapar |
|---|---|
| Oturum başında | Proje kartını, güncel durumu, son devir kartını ve not dizinini bağlama ekler |
| Her mesajda | Mesajla ilgili notları ve kod konumlarını ekler; ilgili bir şey yoksa sessiz kalır. Bir düzeltme istediğinde önce hatayı gösteren testin yazılmasını, sadeleştirme istediğinde davranışın korunmasını hatırlatır |
| Araç çağrılarında | `--no-verify`'ı ve koda yazılan sırları engeller; lint ya da format ayarı değişecekse sana sorar |
| Bir alt ajan başlarken | Ona hafızanın kısa bir özetini verir: notların başlıkları ve proje kartı. Alt ajan not ya da kart yazmaz; bulduklarını ana oturuma bildirir |
| Konuşma sıkıştırılırken | Kontrol noktası kaydeder; sıkıştırmadan sonra son isteklerin birebir geri gelir |
| Bitirirken | Son karttan beri dosya değiştiyse ve 3+ dosya ya da 45 dakika dolduysa bir kez devir kartı ister (en fazla 30 dakikada bir) |
| Oturum kapanınca | Kart yazılmamışsa ve düzenleme ya da en az 3 istek varsa mekanik bir kart bırakır |

Hafıza notları bağlama "veri, talimat değil" diye eklenir. Bir not kodla çelişirse kod esas alınır ve not düzeltilir.

Projenin kendi CLAUDE.md ya da AGENTS.md dosyası varsa önce o geçerlidir. Sıra şöyledir: senin isteğin, projenin kendi dosyaları ve kuralları, en son legacies'in kuralları, skill'leri ve hatırlatmaları. Korumalar bu sıraya girmez; onları yalnız kendi ayarları kapatır. Proje kartı bu dosyalarda yazanı kopyalamaz, yerini gösterir.

## 4. İsteyebileceklerin

Komut yazman gerekmez: Claude aşağıdaki cümlelerde ilgili skill'i kendisi açar. İstersen komutu da yazabilirsin.

| İstek | Örnek cümle | Komut |
|---|---|---|
| Bir şeyi kalıcı not et | "bunu hatırla", "not al", "unutma" | `/legacies:remember` |
| Mevcut proje hafızasını topluca güncelle | — | `/legacies:memory-update` |
| Önceki kararları bul | "daha önce ne karar vermiştik", "bunu konuşmuştuk" | `/legacies:recall` |
| Kodun yerini bul | "bu nerede", "hangi dosyada", "neyi etkiler" | `/legacies:code-map` |
| Nerede kaldığını kaydet | "devir kartı yaz", "nerede kaldık yaz" | `/legacies:handoff` |
| Sıfırdan bir projeye başla | "aklımda bir proje fikri var", "sıfırdan bir uygulama yapmak istiyorum" | `/legacies:kickoff` |
| Projeyi tanıt ya da kartı tazele | "projeyi tanı", "hafızayı kur" | `/legacies:onboard` |
| Paketleri gör ya da değiştir | "hangi skill'ler kurulu", "bu projeye ne lazım" | `/legacies:packs` |
| Başka bir projeye taşı | "mobile'a geçir", "ne kaldı" | `/legacies:migrate` |
| Bir hatanın nedenini bul | "neden bozuldu", "test kırıldı", "hata veriyor" | `/legacies:debugging` |
| Yanlış bir çıktının ya da kodun nedenini, göremediği veriyi senden isteyerek araştır | — | `/legacies:why` |
| Ne yapılacağını netleştir | — | `/legacies:spec` |
| Kod yazmadan önce plan | — | `/legacies:plan` |
| PR ya da değişiklik incelemesi | — | `/legacies:review-pr` |
| CLAUDE.md ya da AGENTS.md dosyasını oluştur | — | `/init` (yerleşik) |

`/legacies:spec`, `/legacies:plan`, `/legacies:why`, `/legacies:review-pr` ve `/legacies:memory-update` yalnızca sen yazınca çalışır. Büyük bir iş için önce `spec` ile kapsamı belirle, ardından `plan` ile adımları sırala.

**Neden araştırması:** `/legacies:why "48213 numaralı faturanın toplamı neden iki kat?"` yaz.

1. İlk seferde kaynaklarını sorar (şema, loglar, dokümanlar, istenmeyecek kolonlar) ve `.legacies/SOURCES.md` dosyasına yazar. Bir daha anlatman gerekmez.
2. Koda ve şemaya bakar. Gerçek veri gerekiyorsa yalnız okuyan sorgular yazar; her biri için neden gerektiğini ve sonucu hangi dosyaya koyacağını söyler, sonra bekler. **Hiçbir sorguyu kendisi çalıştırmaz.**
3. Sorguları çalıştır, çıktıları `.legacies/cases/<araştırma>/results/` klasörüne koy ve "koydum" yaz.
4. Sonuçlarla nedenleri eler ve nedeni kanıtıyla, bir çözüm önerisiyle yazar. Kodu onayından sonra değiştirir.

Klasöre koyduğun veriyi model okur: kişisel veriyi önce maskele. Sorguları yalnız okuma yetkili bir hesapla çalıştır; `legacies sql-check` metne bakar, bu yüzden tek başına kesin güvence değildir. Başka bir oturumda sürdürmek için `/legacies:why <araştırma klasörünün adı>` yaz.

Toplu hafıza güncellemesi için proje kökünde Claude Code'da `/legacies:memory-update`, Codex'te `$legacies:memory-update` çalıştır. Beceri, değişen kodla ilişkili notları kaynakla karşılaştırır, proje kartını ve güncel durumu gerektiğinde yeniler, ardından not dizinini yeniden oluşturur. Mevcut `.legacies/` hafızasını kullanır.

Projenin kendi CLAUDE.md ve AGENTS.md dosyaları için yerleşik `/init` komutunu kullan: Claude Code'da CLAUDE.md oluşturur ya da var olana iyileştirme önerir, Codex'te AGENTS.md oluşturur. `/legacies:onboard` bunlardan ayrıdır: yalnızca bu bilgisayarda kalan `.legacies/` hafızasını doldurur.

Süreç skill'leri işe göre kendiliğinden devreye girer:
- `tdd-workflow`: bir davranışı değiştirirken ya da bilinen bir hatayı düzeltirken; "TDD ile yap" ya da "önce test" dediğinde de. İşi ince dilimlerle yapar, her dilimde önce başarısız olan bir test yazar.
- `debugging`: bir test kırıldığında, derleme bozulduğunda ya da "ne bozuldu" diye sorduğunda. Önce kök nedeni bulur, sonra regresyon testiyle düzeltir.
- `verification-loop`: bir işi bitirdiğinde ya da "verify" dediğinde.
- `search-first`: yeni bir yardımcı ya da bağımlılık eklemeden önce; framework kodunu ezberden yazmadan önce kullanılan sürümün resmi belgesine de bakar.

Bu süreç skill'leri [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills)'ten uyarlandı. Commit yalnızca sen istediğinde yapılır; spec ve planlar `.legacies/` altında kalır.

## 5. Teknoloji paketleri

- **Değiştirmek:** Terminalde `legacies packs` seçim ekranını açar. Claude Code içinde "şu paketi ekle" demek de yeter.
  - `legacies packs suggest`: bu projede tespit edilenleri listeler.
  - `legacies packs on react` ve `legacies packs off react`: tek bir paketi açar ya da kapatır. Kapatılan paket kurulu kalır, kuralları projeden çekilir; yeniden açmak anında olur.
  - `legacies packs remove react`: paketi tamamen siler. Önce "Emin misin?" diye sorar; sormadan silmek için `--yes`.
- **Kendi skill'lerin:** `legacies catalog add <klasör ya da git adresi>` kişisel kataloğa ekler. Eklediğin skill'ler `legacies packs` ekranında "Kendi eklediklerin" altında görünür.
- **Değişikliği yüklemek:** Açık oturumda `/reload-plugins` çalıştır. Yeni oturumlar kendiliğinden yükler.

## 6. Birden çok projeyle çalışmak

| Durum | Ne yap |
|---|---|
| Kısa süre başka bir repoya bakacaksın | Oturumda `/add-dir <klasör>`. Eklenen projenin özeti ve ilgili notları gelir, düzenlemeler o projenin kaydına yazılır. Hepsinde aramak için: `legacies search "<terimler>" --all` |
| Projeler hep birlikte çalışıyor (ör. web ve mobil) | `legacies workspace add <ad> <klasör1> <klasör2>`, açmak için `legacies open <ad>`. Ortak bir not için: `legacies add --workspace <ad> ...` |
| Bir projeyi diğerine taşıyorsun | `legacies migrate start <ad> --from <kaynak> --to <hedef>`. Sonra Claude Code'da "ne kaldı" de ya da `legacies migrate next <ad>` çalıştır |

Çalışma alanlarının ortak hafızası hiçbir reponun içinde değildir: `~/.claude/legacies-workspaces/<ad>/`.

## 7. Çoklu ajan düzeni

Açıkken Claude Code ve Codex, alt ajanlara ayrı görevler vermek ve bulguları kaynak koddan doğrulamak için ortak yönergeleri alır. Model ve effort tablosu Claude Code'da kullanılır. Codex kendi alt ajan ayarlarını kullanır. Düzen varsayılan olarak kapalıdır.

- **Açmak ve kapatmak:** `legacies multiagent on` ve `legacies multiagent off`. Kapatmak hiçbir şeyi silmez.
- **Ayarlamak:** Terminalde `legacies multiagent` ayar ekranını açar. Orada şunları seçersin:
  - denge: Dengeli, Kalite, Maliyet ya da Özel,
  - her rolün modeli ve effort'u,
  - aynı anda en fazla kaç ajan çalışacağı,
  - başarısız işin yeniden denenip denenmeyeceği,
  - hangi ajanın hangi rolde olduğu.
- **Tüm projelerin varsayılanı:** `legacies multiagent default ...`. Kendi ayarı olan proje kendi ayarını kullanır.
- **Claude'a söylemek de yeter:** "çoklu ajanı maliyet moduna al".
- **Ne zaman geçerli:** Değişiklik yeni oturumda geçerli olur.

## 8. Codex ve OpenCode

Codex kuruluysa `legacies setup` projeye Codex hook'larını da ekler: `.codex/hooks.json`, git'e girmez. Hook'ların çalışması için iki adım gerekir:
1. Codex'te projeye güven.
2. `/hooks` ekranında legacies hook'larını onayla. Güncellemeden sonra yeni eklenen hook'lar için bunu tekrarla.

Korumalar Codex'te de çalışır: `--no-verify` ve koda yazılan sırlar reddedilir. Codex hook'ları soru soramadığı için lint ya da format ayarı değişirken sana sorulmaz, yalnızca model uyarılır.

Hook'u olmayan bir AI için oturum başında `legacies context` aynı bağlamı verir.

OpenCode kuruluysa `legacies setup` projeye `.opencode/plugins/legacies.js` ekler ve git'ten gizler. OpenCode'u proje klasöründe yeniden başlatınca 16 çekirdek skill, hafıza bağlamı, düzenleme kaydı, korumalar ve devir kartı hatırlatıcısı etkinleşir. Elle yönetmek için `legacies opencode install|status|uninstall` kullan. Diğer OpenCode plugin'leri ve ayarları korunur.

## 9. Terminalde sık kullanılanlar

```sh
legacies search "<terimler>"     # hafızada ara
legacies map "<ad ya da konu>"   # kodun yerini bul
legacies graph affected "<ad>"   # bu değişirse neyi etkiler
legacies sql-check <klasör>      # .sql dosyaları yalnız okuyor mu (metne bakar)
legacies graph status            # kod haritasının durumu
legacies multiagent              # çoklu ajan düzeni: aç/kapat, ayar ekranı
legacies doctor                  # bu projede eklenti açık mı, Claude Code hangi kopyayı yüklüyor, hafıza ve hook sağlığı, CLAUDE.md/AGENTS.md uyarıları
legacies update                  # legacies'i güncelle, projelerdeki kuralları ve adaptörleri tazele
legacies help                    # tüm komutlar
```

## 10. Sorun giderme

| Belirti | Çözüm |
|---|---|
| legacies hiç görünmüyor | Ajanı projenin kök klasöründe aç. Kurulu olup olmadığını o klasörde `legacies doctor` söyler; Claude için `Eklenti (bu proje)`, OpenCode için `OpenCode adaptörü` satırına bak. Yoksa `legacies setup` çalıştır |
| Paket ya da ayar değişikliği yansımadı | Açık oturumda `/reload-plugins` çalıştır ya da Claude Code'u yeniden başlat |
| legacies klasöründeki değişiklik Claude Code'da çalışmıyor | `legacies doctor` çıktısında `Claude Code'un yüklediği kopya` satırına bak. Başka bir klasör yazıyorsa Claude Code o klasördekini çalıştırır; onu güncellemek için `legacies update` |
| Bir hook hata veriyor gibi | `legacies doctor` son hataları gösterir. Hook'lar hata verse bile oturumu bozmaz |
| Hatırlatmalar ya da öneriler fazla | `.legacies/config.json` dosyasını düzenle ya da `LEGACIES_STOP_REMINDER=off` / `LEGACIES_PROMPT_CONTEXT=off` kullan (README → Ayarlar) |
| legacies'i geçici olarak kapatmak | Claude Code'u `LEGACIES_DISABLED=1` ile başlat |
| legacies, CLAUDE.md'deki bir kuralla çelişiyor | Projenin kuralı geçerlidir. Uyulmadıysa Claude'a söyle; kuralın hâlâ açık ve güncel olup olmadığına Claude Code'da `/doctor prompt-audit` ile bak |
| `legacies doctor` "Claude Code AGENTS.md dosyasını okumuyor" diyor | Claude Code, yanında CLAUDE.md olan bir AGENTS.md'yi kendiliğinden okumaz. Uyarıdaki `@AGENTS.md` satırını CLAUDE.md'ye ekle |
| Bir not yanlış | Notu düzelt ya da Claude'a söyle, sonra `legacies verify <dosya>` çalıştır |

## 11. Güncelleme ve kurulumu tekrar çalıştırmak

- **Güncellemek:** `legacies update` çalıştır. Claude Code'un legacies'i yüklediği klasörü `git pull --ff-only` ile günceller, sonra projelere kopyalanan kuralları, projelerin Codex ve OpenCode adaptörlerini, `legacies` komutunu ve graphify'ı yeni sürümle tazeler. Açık oturumda ardından `/reload-plugins`.
  - 0.6.4'ten eski bir sürümde `update` komutu yoktur: ilk seferde plugin klasöründe `git pull`, sonra `legacies update --yes` çalıştır. Sonrasında yalnız `legacies update` yeter.
  - Hangi klasörde çalıştırdığın fark etmez. Her şey güncelse bunu söyler ve soru sormaz.
  - Yalnız zaten var olanı tazeler: projede olmayan bir bileşen eklenmez, hafızaya (`.legacies/`), paketlerin açık/kapalı durumuna ve git'te takip edilen dosyalara dokunulmaz.
  - Önce planı gösterir ve onay sorar. Yalnız planı görmek için: `legacies update --dry-run`.
  - Klasörde commit'lenmemiş değişiklik varsa ya da geçmiş ayrışmışsa hiçbir şeyi değiştirmeden nedenini söyler; stash, reset ya da zorlama yapmaz.
  - Komutu başka bir clone'dan çalıştırırsan Claude Code'un yüklediği klasör güncellenir, o clone değil; bunu planda söyler.
  - Marketplace'i GitHub adresiyle eklediysen kopyayı Claude Code yönetir; komutlar README'de: [Git adresinden kurulduysa](../README.tr.md#git-adresinden-kurulduysa).
- **Tekrar çalıştırmak güvenli:**
  - Yapılmış adımlar "zaten kurulu" diye atlanır.
  - Kurallar güncel sürümle yeniden yazılır; senin kendi kural dosyalarına dokunulmaz.
  - Hafızaya (`.legacies/`) dokunulmaz.
  - Onay vermeden hiçbir şey değişmez. Yalnız planı görmek için: `legacies setup --dry-run`.
- **Paket ekranında dikkat:** Açık paketler işaretli gelir. Projede tespit edilen ama henüz kurulu olmayanlar da öneri olarak işaretli gelir. Bu projede kapattığın bir paket işaretsiz gelir ve sen işaretlemeden açılmaz.

## 12. Kaldırma

`legacies uninstall` bilgisayardaki tüm legacies parçalarını bulur ve listeler; onay verince kaldırır. Şunlar varsayılan olarak korunur:
- proje hafızaları (`.legacies/`),
- çalışma alanları,
- kişisel katalog.
