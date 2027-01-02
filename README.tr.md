# legacies

[English](README.md) · **Türkçe**

legacies, Claude Code, Codex CLI ve OpenCode için projeye özel ve yalnızca bu bilgisayarda duran bir hafıza ve iş akışı plugin'i. Üç sorunu çözüyor:

- Her yeni oturumda "önce projeyi incele" adımını tekrarlamak.
- Uzun oturumlarda sıkıştırmadan (compaction) sonra bilginin kaybolması.
- Bir oturumun, arkasında "nerede kaldık" bilgisi bırakmadan kapanması.

Hafızanın yanında **proje başına teknoloji paketleri** gelir. Kurulum projenin dillerini, framework'lerini ve veri katmanını dosyalarından tespit eder ve uygun paketleri işaretli önerir. Katalogdaki diğer paketler, uygun resmi plugin'ler ve kendi eklediğin skill'ler de aynı listede durur; hepsi sonradan açılıp kapatılabilir (bkz. [Teknoloji paketleri](#teknoloji-paketleri)).

Birbirine bağlı projeler (örneğin web ve mobil) bir **çalışma alanında** toplanır: `legacies open <ad>` hepsini tek bir oturumda, ortak hafızalarıyla açar (bkz. [Birden çok proje](#birden-çok-proje)).

<p align="center">
  <img src="docs/images/calisma-alani-sema.png" width="760" alt="İki proje ve ortak hafıza, legacies open ile tek bir Claude Code oturumunda birleşiyor">
</p>

Model çağırmıyor, kullanırken ağa bağlanmıyor (yalnız kurulum uv ve graphify'ı indirir), npm bağımlılığı yok. Windows, macOS ve Linux'ta çalışır. MIT lisanslıdır.

**Nasıl kullanılır:** Kurulumdan günlük kullanıma ve sorun gidermeye kadar adım adım anlatım için [Kullanım rehberi](docs/KULLANIM.md). Bu README başvuru belgesidir.

## Gereksinimler

| | Gerekli mi | Ne için | Kurulum |
|---|---|---|---|
| **Node.js 18+** | Zorunlu | Hook'lar, CLI ve kurulum programı | macOS: `brew install node` · Linux: [nvm](https://github.com/nvm-sh/nvm) · Windows: `winget install OpenJS.NodeJS.LTS` |
| **git** | Zorunlu | Bayatlık tespiti, `.git/info/exclude` | macOS: `xcode-select --install` · Linux: `sudo apt install git` · Windows: `winget install Git.Git` |
| **Claude Code** | Claude kullanacaksan | Ana plugin, teknoloji paketleri ve Claude hook'ları. 2.1.308 ve sonrasıyla test edildi | macOS/Linux: `curl -fsSL https://claude.ai/install.sh \| bash` · Windows: `irm https://claude.ai/install.ps1 \| iex` |
| **OpenCode 2** | OpenCode kullanacaksan | V2 server plugin adaptörü ve 16 çekirdek skill. 2.2.5 ve sonrasıyla test edildi | [opencode.ai/docs](https://opencode.ai/docs/) |
| **uv** | Kurulum programı kurar | graphify'ı (kod haritası) ve gerekirse onun Python'unu kurar | Elle gerekmez; yoksa kurulum programı sabit sürümünü (0.11.28) resmi kurucusuyla kurar |
| **graphify** | Kurulum programı kurar | Kod haritası motoru | Elle gerekmez; sabit sürümü (0.9.93) bilgisayara bir kez, legacies'in veri klasörüne kurulur (~140 MB). Senin kurduğun bir graphify'a dokunulmaz |
| **Codex CLI** | İsteğe bağlı | Codex adaptörü | Codex kuruluysa kurulum programı adaptörü önerir |

Claude Code veya OpenCode'dan en az biri gerekir; ikisi birlikte de kullanılabilir. Kurulum programı gereksinimleri denetler: eksik bir şey varsa hiçbir şeyi değiştirmeden durur ve bulunduğun platform için kurulum komutunu gösterir. Kurulumdan sonra `legacies doctor` proje adaptörlerini de gösterir.

## Kurulum programı

Plugin'i `git clone` ile kalıcı bir klasöre al, ardından o klasörde bilgisayarı hazırla (marketplace kaydı ve `legacies` komutu; hiçbir projeye kurulmaz):

```sh
# macOS / Linux
git clone https://github.com/FurkanSahinnn/legacies.git ~/legacies
cd ~/legacies && sh install.sh

# Windows (PowerShell)
git clone https://github.com/FurkanSahinnn/legacies.git $HOME\legacies
cd $HOME\legacies; .\install.cmd
```

Sonra her projenin klasöründe `legacies setup`: çekirdek o projeye kurulur, proje taranır ve paket seçim ekranı açılır.

`sh install.sh` klasör kopyalanırken çalıştırma izni kaybolsa da çalışır. Kurulum programı izinleri kendisi düzeltir; sonrasında `./install.sh` ve `./uninstall.sh` de çalışır.

Kurulum programı animasyonlu ve etkileşimli bir terminal arayüzüyle şu sırayla ilerler:

1. **Sistem kontrolü:** Node, git, Claude Code, OpenCode ve isteğe bağlı Codex. graphify ve uv'nin durumunu da gösterir.
2. **Mevcut kurulumun analizi:**
   - Etkin plugin'lerin hangi hook'ları kullandığına bakar. Oturum başında bağlam ekleyen ikinci bir hafıza sistemi (örneğin ECC) varsa çakışmayı ve önerilen komutu gösterir.
   - Aynı adlı skill'leri, `settings.json`'daki kendi hook'larını ve bozuk JSON'u kontrol eder.
3. **Seçenekler:**
   - **Kapsam:** yalnız bu proje, yalnız senin için, bu bilgisayarda; [global kurulum yok](#kapsam-proje-bazlı). Plugin klasöründe çalışınca varsayılan "hiçbir projeye kurma"dır: yalnız hazırlık yapılır.
   - **Ek bileşenler:** kurallar, her terminalde `legacies` komutu, bu projenin Codex ve OpenCode adaptörleri, [çoklu ajan düzeni](#çoklu-ajan-düzeni) (açılırsa denge sorulur). Enter ile açılıp kapatılır; bitince listenin en altındaki **[ Onaylıyorum ]** satırında Enter'a basılır. Hiçbir şey hemen değişmez: önce plan gösterilir ve onay sorulur. Kod haritası motoru graphify seçenek değildir, her kurulumda gelir (`--no-graphify` ile atlanır).
   - **Eski global kurulum:** Önceki bir sürümün global kurulumu bulunursa kaldırılması önerilir.
4. **Plan:** Yapılacakların ve **dokunulmayacakların** tam listesi. Onay vermeden hiçbir şey değişmez.
5. **Kurulum:** Her adım ayrı bir göstergeyle çalışır. Hata olursa kurulum durur; tekrar çalıştırınca tamamlanan adımlar yeniden yapılmaz.
6. **Paket seçimi:** Proje bazlı kurulumda proje taranır ve [seçim ekranı](#teknoloji-paketleri) açılır.
7. **Doğrulama ve özet:** Sıradaki adımları bir kutuda gösterir. `legacies` komutunun klasörü PATH'te değilse kabuğuna (zsh, bash, fish, PowerShell) uygun komutu kutunun altında tek satır olarak verir, böylece kopyalayıp yapıştırabilirsin.

Claude Code'un ayarları **yalnızca resmi `claude plugin ...` komutlarıyla** değiştirilir; kurulum programı `settings.json` dosyasını kendisi düzenlemez. Kurulumdan sonra plugin klasörünü silme ya da taşıma, çünkü plugin oradan yüklenir. Güncellemek için `legacies update` çalıştır (bkz. [Güncelleme](#güncelleme)).

Etkileşimsiz kullanım:

```sh
./install.sh --dry-run                     # yalnızca analiz ve plan; hiçbir şey değişmez
./install.sh --yes                         # plugin klasöründe: yalnız hazırlık
legacies setup --yes --scope local --packs # bir projede: çekirdek + tespit edilen paketler
legacies setup --yes --scope local --multiagent  # çoklu ajan düzeni açık
./install.sh --help
```

Plugin zaten kuruluysa `legacies setup` aynı programı açar; bileşen eklemek ya da çıkarmak için de kullanılır. Tekrar çalıştırmak güvenlidir: yapılmış adımlar atlanır, kurallar güncel sürümle yeniden yazılır, hafızaya dokunulmaz. Paket ekranında projede tespit edilip kapalı olan paketler öneri olarak işaretli gelir; bilerek kapattığın bir paket varsa işaretini kaldır.

## Güncelleme

```sh
legacies update             # planı gösterir, onay sorar
legacies update --dry-run   # yalnızca plan; hiçbir şey değişmez
legacies update --yes       # sormadan
```

`legacies update` elle yapılan iki adımı tek komutta yapar: plugin klasörünü günceller, sonra projelere kopyalananları yeni sürümle tazeler. Hangi klasörde çalıştırıldığı fark etmez. Kopya zaten güncelse ve projelerde farklı bir şey yoksa bunu söyler ve soru sormaz.

**0.6.4'ten eski bir sürümden geliyorsan:** o sürümlerde `update` komutu henüz yok; bu yüzden ilk seferde yeni sürümü elle çekmen gerekir. Sonrasında yalnız `legacies update` yeter.

```sh
cd <legacies'i clone ettiğin klasör>
git pull
legacies update --yes
```

- **Hangi kopya:** Claude Code'un legacies'i yüklediği klasör, yani marketplace'in kayıtlı olduğu klasör güncellenir. Komut başka bir kopyadan çalıştırılırsa (örneğin geliştirme için ikinci bir clone) bu söylenir ve o kopyaya dokunulmaz. Claude Code'un hangi klasörü yüklediğini ve o klasörün bu kopyanın kaç commit gerisinde olduğunu `legacies doctor` da gösterir. Claude Code yoksa (yalnız OpenCode ya da Codex) komutun çalıştığı kopya güncellenir. Claude Code legacies'i bir git adresinden yüklüyorsa o kopyayı kendisi yönetir ve `legacies update` ona dokunmaz; bkz. [Git adresinden kurulduysa](#git-adresinden-kurulduysa).
- **Çekme:** Yalnızca fast-forward yapılır (`git pull --ff-only`). Commit'lenmemiş değişiklik, ayrık HEAD (detached), upstream'i olmayan bir dal ya da ayrışmış bir geçmiş varsa nedeni gösterilir ve hiçbir şey değişmez. legacies stash, reset ya da zorlama yapmaz.
- **Tazeleme:** Çekilen kod ayrı bir süreçte çalışır ve yalnızca zaten var olanı yeniler: projelere kopyalanan kurallar (`.claude/rules/legacies-*.md`, paket kuralları dahil), projenin Codex hook'ları ve OpenCode adaptörü, `legacies` komutu ve legacies'in kendi graphify'ı (sabitlenen sürüm değiştiyse).
- **Codex:** Codex skill'leri kendi kopyasından yükler; `git pull` bu kopyayı değiştirmez. Codex'te açık olan çekirdek ve paketler, dosyaları farklıysa `codex plugin add` ile yeniden kopyalanır. Codex'te kapalı olan bir plugin'e dokunulmaz, çünkü eklemek onu yeniden açar. Codex legacies'i başka bir klasörden ya da git adresinden aldıysa özet, yenileyen komutları yazar.
- **Dokunulmayanlar:** Projede olmayan bir bileşen eklenmez. Hafızaya (`.legacies/`), plugin'lerin ve paketlerin açık/kapalı durumuna ve git'te takip edilen dosyalara dokunulmaz. Başka bir kopyayı çalıştıran hook'lar ve takip edilen kurallar özette "Elle bakılacaklar" altında, ne yapılacağıyla birlikte listelenir.
- **Hatalar:** Klasörü silinmiş bir proje not düşülerek atlanır. Bir projede hata olsa da diğerleri tazelenir; özet hangisinin başarısız olduğunu söyler.
- **Yalnız tazelemek:** `--no-pull` çekmeden yalnızca tazeler (örneğin `git pull`'u elle yaptıysan).

Bitince açık oturumlarda `/reload-plugins` çalıştır; yeni oturumlar kendiliğinden yükler.

### Git adresinden kurulduysa

Marketplace klonlanmış bir klasör yerine GitHub adresiyle eklendiyse Claude Code kendi kopyasını tutar. İlk komutu bir kez, diğer ikisini legacies kullanan her projenin klasöründe çalıştır:

```sh
claude plugin marketplace update legacies                      # yalnızca listeyi yeniler
claude plugin update legacies@legacies --scope local           # plugin'i günceller
legacies setup                                                 # projenin kurallarını ve adaptörlerini tazeler
```

Paketler de aynı şekilde güncellenir: `claude plugin update legacies-<paket>@legacies --scope local`. Sonra `/reload-plugins` çalıştır. Böyle bir marketplace'te otomatik güncelleme varsayılan olarak kapalıdır; `/plugin` → Marketplaces ekranından açılabilir.

## Kaldırma

```sh
legacies uninstall        # ya da plugin klasöründe: sh uninstall.sh  /  .\uninstall.cmd
```

Kaldırma programı önce bilgisayardaki tüm legacies parçalarını bulur ve listeler:
- plugin (her projede),
- marketplace kaydı,
- proje kuralları,
- `legacies` komutu,
- projelerdeki Codex hook'ları,
- projelerdeki OpenCode adaptörleri,
- eski sürümlerden kalan global kurallar ve Codex adaptörü,
- veri klasörü (legacies'in graphify kopyası dahil; senin kurduğun bir graphify kalır),
- çoklu ajan ayarları.

Onay verince hepsini kaldırır. Varsayılanları güvenli taraftadır:

- **Proje hafızaları (`.legacies/`) silinmez.** Hafızalar senin verindir; silmek istediklerini tek tek seçersin ya da `--delete-memories` kullanırsın. Silinince legacies'in `.git/info/exclude` dosyasına eklediği satırlar da kaldırılır.
- **Kaynak klasör silinmez.** İstersen elle silebilirsin.
- **ECC geri açılabilir.** Kurulum ECC'yi kapattıysa kaldırma onu yeniden açmayı önerir.
- **Onay sorusunun varsayılanı "hayır".** Etkileşimsiz kullanım için: `--yes`.

## Ne yapar

| Ne zaman | Ne olur |
|---|---|
| Oturum başında | Proje kartı, güncel durum, son devir kartı, not dizini ve tazelik bilgisi bütçeli olarak (≤8.000 karakter) bağlama eklenir. Bütçe dar kalırsa önce not dizini tam sığdırılır, proje kartının sonu kırpılır. |
| Her mesajda | Mesajla ilgili kod konumları ve notlar bütçeye sığdığı kadar eklenir (varsayılan 2.500 karakter). Kod konumları önce gelir. Bayat notlar doğrulanmalı olarak işaretlenir. Yalnızca gösterilen konumlar ve notlar oturum kaydına işlenir. Kod davranışında bir hata düzeltiliyorsa önce hatayı gösteren testin yazılması hatırlatılır; sadeleştirme ya da refactor isteğinde davranışın korunması ve farklı sonuç veren her girdinin belirtilmesi istenir. |
| Dosya düzenlenince | Değişen dosya oturum kaydına yazılır. |
| Alt ajan başlarken | Alt ajana hafızanın kısa bir özeti eklenir (≤4.000 karakter): not dizini (başlık, özet, dosya) ve proje kartı. Claude Code'un kendi yardımcı ajanlarına (`claude-code-guide`, `statusline-setup`) eklenmez. Alt ajanların araç çağrılarında korumalar ve düzenleme kaydı da çalışır. |
| Sıkıştırmadan önce | Bir kontrol noktası kaydedilir: kullanıcının son istekleri (birebir), yapılacaklar, değişen dosyalar, commit'ler ve git durumu. |
| Sıkıştırmadan sonra | Hafıza ve kontrol noktası yeniden bağlama eklenir (≤9.000 karakter). Claude'un sıkıştırma özeti de diske yazılır. |
| Tur sonunda | ≥3 dosya değiştiyse (ya da 45 dakika geçtiyse) ve güncel bir devir kartı yoksa, model **bir kez** durdurulup kartı yazması istenir. Ardından 30 dakika bekleme süresi başlar. |
| Oturum sonunda | Kart yazılmadıysa mekanik bir kart bırakılır. Eski kartlar silinmez, aynen arşive taşınır. |

`.legacies/` klasörü olmayan projelerde hook'lar hiçbir şey yapmaz. Tek istisna: git repolarında, haftada en fazla bir kez, tek satırlık bir kurulum ipucu gösterilir.

## Teknoloji paketleri

Her paket ayrı bir plugin'dir (`legacies-<paket>@legacies`) ve çekirdeğe bağlıdır. Claude Code bir plugin'in skill'lerini tek tek kapatamadığı için seçim birimi pakettir: dil, framework, veri katmanı, bulut, test, mimari, süreç ve sektör. Katalogda 75 paket, 223 resmi plugin önerisi ve senin eklediklerin var; paket listesi `catalog/registry.json` dosyasında. Paketlerin içeriği iki kaynaktan geliyor:
- 59 paket ECC'den seçilip temizlenmiş içerikten derleniyor.
- 16 paket ve 7 ek skill ECC'de hiç olmayan konular için legacies'e yazıldı (`catalog/original/`): tasarım kalıpları, DDD, CQRS/event sourcing, mikroservis, Svelte, Astro, React Router 8 (Remix), Electron, Tauri, Flask, SQLAlchemy, Symfony, SQLite, Elixir/Phoenix, Scala, Haskell, R, shell, Godot, Cypress, Go ve Rust web servisleri, EF Core. Bu skill'ler Ekim 2026'daki güncel sürümlere göre resmi dokümanlardan doğrulandı; Go, Rust ve Cypress örnekleri derlenerek denendi.

```sh
legacies packs                      # tespit + seçim ekranı (projenin klasöründe)
legacies packs suggest              # yalnız tespit sonuçları ve kanıtları
legacies packs list                 # tüm katalog; açık olanlar [x]
legacies packs on go vercel         # paket ya da resmi plugin aç
legacies packs off go               # kapat: kurulu kalır, yeniden açmak anında
legacies packs remove go            # sil: kaldırır, kurallarını çeker; önce "Emin misin?" diye sorar
legacies catalog add <klasör|git-url>   # kendi skill'lerin (tek skill, skill klasörü ya da plugin)
```

- **Tespit:** Şu dosyalar okunur: `package.json`, `requirements*.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `pom.xml`/Gradle, `*.csproj`, `composer.json`, `Gemfile`, `pubspec.yaml` ve docker-compose dosyaları. İşaret dosyaları (`next.config.*`, `angular.json`…) monorepo alt klasörlerinde de bulunur. Her öneri kanıtıyla gelir (`package.json: next`). Yalnızca birkaç dosya uzantısına dayanan zayıf eşleşmeler işaretsiz önerilir. İsimden tahmin yapılmaz: bir MySQL projesine Supabase paketi önerilmez.
- **Seçim ekranı:** Tespit edilenler üstte ve işaretli gelir; bu projede kapattıkların işaretsiz kalır. Diğer paketler, kendi eklediklerin ve resmi plugin'ler gruplar halinde altta durur. `a` tuşu imlecin bulunduğu grubun tamamını seçer ya da temizler.
- **Resmi plugin'ler:** Yalnızca sürpriz yaratmayanlar önceden işaretlenir. Hook ya da MCP sunucusu getirenler ve içeriği yerelde doğrulanamayanlar notuyla birlikte işaretsiz gelir. Dil sunucusu plugin'leri, sunucusu PATH'teyse işaretlenir.
- **Kapsam:** Paketler yalnız senin için, yalnız bu projede açılır (`.claude/settings.local.json`). legacies projenin ortak `.claude/settings.json` dosyasına hiç yazmaz.
- **Kurallar:** Plugin'ler kural taşıyamadığı için paketlerin kuralları projenin `.claude/rules/` klasörüne `legacies-*.md` adlarıyla kopyalanır. Bu dosyalar git'ten gizlenir. Paket kapanınca kuralları da silinir. Projenin commit'lediği bir kural dosyası ne değiştirilir ne silinir.
- **Kendi skill'lerin:** `legacies catalog add` onları bu bilgisayardaki kişisel kataloğa koyar (`~/.claude/legacies-catalog`, marketplace adı `legacies-personal`). Git kaynakları eklendikleri commit'e sabitlenir. Ardından paketler gibi proje başına açılırlar. `legacies uninstall` kişisel kataloğa dokunmaz.
- **Claude Code içinde:** `/legacies:packs` önerileri gösterir, seçimi sana sorar ve uygular. `/plugin` ekranı da paketleri listeler. Değişikliği açık oturuma yüklemek için `/reload-plugins`.

## Birden çok proje

Bir terminalden başka bir repoya bakmak ya da bir projeyi diğerine taşımak (örneğin web client'tan mobil uygulamaya) için üç kademe var.

**1. Oturuma proje eklemek (`/add-dir`):**
- **Eklenen projenin özeti:** Claude Code'da `/add-dir <klasör>` dediğinde, o projenin kartı, güncel durumu ve not dizini kısaca bir sonraki tura eklenir.
- **İlgili notlar:** Sonraki mesajlarda o projenin ilgili notları da kendi etiketiyle gelir (`[mobil · gotcha] …`).
- **Düzenlemelerin kaydı:** Hangi projenin dosyasını düzenlersen, düzenleme o projenin kaydına yazılır. Bitirirken hatırlatma her proje için ayrı kart ister (`legacies handoff --project <klasör>`). Kart yazılmazsa oturum sonunda o projeye mekanik bir kart bırakılır.
- **`/cd` ile geçmek:** Oturum `/cd` ile başka bir projeye geçerse, o projenin başlangıç bağlamı ilk mesajda bir kez verilir.
- **Ortak arama:** `legacies search "<terimler>" --all`, oturumun bütün projelerinde ve çalışma alanlarında arar.

**2. Çalışma alanı:** Birlikte çalışılan projeleri adlandırılmış bir grupta toplar. Projeleri bir kez gruba eklersin; sonra `legacies open <ad>` hepsini tek bir Claude Code oturumunda açar. Her seferinde hangi klasörlere bakılacağını ve aralarındaki kuralları yeniden anlatman gerekmez.

<p align="center">
  <img src="docs/images/calisma-alani-sema.png" width="760" alt="İki proje ve ortak hafıza, legacies open ile tek bir Claude Code oturumunda birleşiyor">
</p>

```sh
legacies workspace add magaza D:\Projeler\magaza-web D:\Projeler\magaza-mobil
legacies open magaza          # Claude Code'u bir üyede açar, diğerlerini --add-dir ile ekler
legacies add --workspace magaza --type decision --title "Web ve mobil aynı token formatını kullanır" --text "..."
```

- **Ortak hafıza:** Projeler arası kararlar (API sözleşmesi, ortak kurallar, eşleme tabloları) çalışma alanının ortak hafızasında durur: `~/.claude/legacies-workspaces/<ad>/`.
- **Neden orada:**
  - Hiçbir reponun içinde değil, çünkü böyle bir kararın sahibi tek bir proje olamaz.
  - Projelerin `.legacies/` klasörleri gibi yalnız bu bilgisayarda durur.
  - `legacies uninstall` ona dokunmaz.
- **Oturum başı:** Çalışma alanındaki bir projede açılan oturuma üyelerin listesi, ortak not dizini ve göçlerin durumu eklenir.
- **Hangi projede açılır:** Komutu bir üyenin klasöründe çalıştırırsan o projede, değilse listedeki ilk projede açılır; `--from <klasör>` ile seçebilirsin. Seçim önemli: projenin kuralları (CLAUDE.md), Claude'un kendi hafıza klasörü ve kod grafı oturumun açıldığı projeden gelir. `--dry-run` çalıştırılacak komutu yalnız yazdırır.

Örnek: web ve mobil iki ayrı repo, ortak bir oturum biçimi kararı var.

<p align="center">
  <img src="docs/images/calisma-alani-kurulum.png" width="760" alt="legacies workspace add, legacies add --workspace ve legacies open --dry-run komutlarının çıktısı">
</p>

Sonraki her `legacies open magaza` oturumunda Claude başlangıçta bunu görür, ek bir açıklama gerekmez:

<p align="center">
  <img src="docs/images/calisma-alani-oturum-basi.png" width="760" alt="legacies workspace show çıktısı: üyeler, çalışma alanı kartı ve ortak hafıza dizini">
</p>

**3. Göç yardımcısı:**

```sh
legacies migrate start web-mobil --from D:\Projeler\magaza-web --to D:\Projeler\magaza-mobil
legacies migrate next web-mobil          # sıradaki maddeler
legacies migrate done web-mobil route:settings/profile --note "form doğrulaması eklendi"
legacies migrate status
```

- **Envanter:** Kaynak projedeki sayfalar ve rotalar, ekranlar, API uçları, bileşenler, hook'lar, durum yönetimi ve servisler çıkarılır. Next.js app/pages, Expo Router, SvelteKit, Nuxt, React Navigation ve Flutter adlandırmaları tanınır.
- **Eşleştirme:** Her madde hedef projede var olanla eşleştirilir: aynı rota (`exact`), aynı ad (`name`, kontrol gerekir) ya da karşılığı yok.
- **Kayıt:** Liste çalışma alanının `migrations/` klasöründe hem JSON hem Markdown olarak durur ve oturum başında özetlenir.
- **Yenileme:** `refresh`, kaynak değiştikçe durumları koruyarak listeyi tazeler.
- **Claude Code içinde:** `/legacies:migrate` maddeleri sırayla taşıtır, doğrulatır ve işaretletir.

Envanter sezgiseldir; bir başlangıç listesidir, her madde taşınmadan önce değerlendirilir.

## Ölçüm

```sh
claude plugin eval . --scaffold --trust-plugin --no-publish     # çekirdek: hafıza katkısı ve skill tetiklenmesi
claude plugin eval . --eval-dir packs/postgres/pack-evals --trust-plugin --no-publish
                                                                # bir paketin içeriği ve tetiklenmesi (paket + çekirdek
                                                                # birlikte yüklenir; kökten çalıştırılır)
npm run bench:hooks                                             # hook gecikmeleri
```

- **Değerlendirme durumları:**
  - Çekirdeğin durumları `evals/`, paketlerinki `catalog/pack-evals/<paket>/` altında. Derleme paket durumlarını paketin içine kopyalar.
  - Her durum plugin'li ve plugin'siz çalışır; fark (`Δ`), plugin'in katkısını gösterir.
- **Maliyet:** Değerlendirme gerçek model çağrısı yapar ve hesabından düşer. Bütçe için `--max-cost-usd` kullan.
- **Windows:** Bash izni gerektiren durumlar ancak WSL2'de çalışır; buradaki durumlar bu yüzden Bash istemez.

## Kapsam: proje bazlı

legacies yalnızca kurulduğu projelerde çalışır; global kurulum yoktur. Her proje çekirdeği ve kendi teknolojilerine uyan paketleri alır; legacies'i kullanmayan projeler bağlam harcamaz. Hafıza da proje başınadır: her projenin kendi `.legacies/` klasörü olur.

Kurulumu `legacies setup` yapar. Elle yapmak istersen önce marketplace'i bir kez ekle: `claude plugin marketplace add <plugin klasörü>`. Sonra proje klasöründe:

```bash
claude plugin install legacies@legacies --scope local
```

Kurulum yalnız senin için, yalnız bu bilgisayardadır. Repo değişmez: `.claude/settings.local.json` git'e girmez, legacies kendi dosyalarını da git'ten gizler.

**Notlar:**
- **Claude Code'u projenin kök klasöründe aç.** Claude Code proje ayarlarını açıldığı klasörden okur. Alt ya da üst bir klasörde açılan oturum, o projenin kurulumunu görmez.
- **Bilgisayar düzeyinde kalanlar:** marketplace kaydı, terminaldeki `legacies` komutu ve graphify. Hiçbiri bir oturuma bağlam eklemez.
  - graphify kod haritasını çıkaran programdır. Bir kez kurulur (~140 MB, `~/.claude/plugins/data/legacies-legacies/graphify/`) ve yalnız legacies kurulu projelerde çalıştırılır.
  - Marketplace kaydı paketlerin kaynağıdır. Silinirse ondan kurulan her plugin de kalkar.
  - `legacies` komutu yeni bir projeyi kurmak (`legacies setup`) ve Codex'in komutları çalıştırabilmesi için gerekir.
- **Hafızası olmayan bir projede:** legacies yalnızca güvenlik korumalarını çalıştırır. Git repolarında haftada en fazla bir kez tek satırlık bir kurulum ipucu da gösterir. Hafıza enjeksiyonu `/legacies:onboard` sonrasında başlar.
- **Eski global kurulum:** Önceki sürümler legacies'i her projeye kurabiliyordu. `legacies setup` böyle bir kurulum bulursa üç parçasını kaldırmayı önerir:
  - kullanıcı kapsamındaki plugin (`--keep-data` ile; plugin verisi proje kurulumlarıyla ortak),
  - `~/.claude/rules` altındaki legacies kuralları,
  - Codex'in global adaptörü.

  Kaldırma proje kurulumundan sonra yapılır ve hafızalara dokunmaz. Bırakmak için `--keep-global` ver. legacies'i kullandığın diğer projelerde de bir kez `legacies setup` çalıştır.
- **Eski ortak kurulum:** Önceki sürümler legacies'i projenin `.claude/settings.json` dosyası üzerinden ekiple de paylaşabiliyordu. legacies artık bunu yapmaz ve o dosyaya dokunmaz; `legacies uninstall` da dokunmaz. Böyle bir kaydı herkes için kaldırmak istersen: `claude plugin uninstall <plugin> --scope project` ya da satırlarını dosyadan sil.
- **Değişiklikleri yüklemek:** Ardından Claude Code'u yeniden başlat ya da `/reload-plugins` çalıştır. Plugin klasörden doğrudan yüklendiği için kod değişiklikleri sürüm artırmadan devreye girer. Hangi klasörden yüklendiğini `legacies doctor` gösterir; başka bir clone'daki değişiklikler devreye girmez.

## Bir projede kullanmak

1. Projenin kök klasöründe Claude Code'u aç ve `/legacies:onboard` çalıştır. Proje bir kez incelenip kaydedilir.
2. Bundan sonra her oturum bu hafızayla başlar.

**Bir fikirden başlıyorsan:** boş klasörde `git init` ve `legacies setup` çalıştır, sonra `/legacies:kickoff <fikrin>` yaz. İlk sürümü tek tek sorularla netleştirir, teknolojiyi seninle seçer, nedenini kaydeder ve çalışan en küçük parçayı planlar. Spec'te ve planda onayını bekler; kod oluşunca sıra onboard'a gelir.

Repodaki hiçbir dosya değişmez: `.legacies/` klasörü, commit'lenen `.gitignore` yerine `.git/info/exclude` dosyasıyla gizlenir.

**Git worktree'leri:** `git worktree add` ile açılan klasörler (`claude --worktree` dahil) ana çalışma klasörünün hafızasını kullanır. Notlar ve devir kartları oraya yazılır, yani worktree silinince kaybolmaz. Notların güncelliği ise worktree'nin kendi dalına göre hesaplanır. Kendi `.legacies/` klasörü olan bir worktree onu kullanmayı sürdürür. Kod grafı ortaktır ve ana klasörün kodundan kurulur. Codex ve OpenCode adaptörleri klasör başına kurulur; bir worktree'de kullanmak için kurulum komutunu orada da çalıştır.

Hangi cümlenin hangi skill'i açtığı, kendiliğinden olanlar ve tüm skill'ler: [Kullanım rehberi](docs/KULLANIM.md), 3. ve 4. bölümler.

## Kendi CLAUDE.md ve AGENTS.md dosyan

Projelerin çoğunda senin ya da ekibinin yazdığı bir CLAUDE.md veya AGENTS.md vardır. legacies onların yanında çalışır:

- **Önce senin dosyaların gelir.** Talimatlar çelişirse önce senin isteğin, sonra senin ve projenin kendi CLAUDE.md, AGENTS.md ve kuralları, en son legacies'in kuralları, skill'leri ve hatırlatmaları geçerlidir. legacies bunu çekirdek kuralında, oturum başında, alt ajanlara ve önce-test ile davranışı-koru hatırlatmalarında söyler. CLAUDE.md'nde testleri QA ekibinin yazdığı yazıyorsa önce-test hatırlatması geri çekilir. [Güvenlik korumaları](#güvenlik-korumaları) buna dahil değildir: onları yalnız kendi ayarları kapatır.
- **Proje kartı onları kopyalamaz.** İkisi de her oturumda yüklenir ve kopya eskir. Bu yüzden kart dosyayı ve başlığı gösterir, yalnız orada olmayanı yazar. Eski bir karttaki kopyaları `/legacies:memory-update` değiştirir.
- **Onları yazmak `/init`'in işidir.** Claude Code'un `/init` komutu CLAUDE.md oluşturur, dosya varsa iyileştirme önerir; Codex'in `/init` komutu AGENTS.md oluşturur, dosya varsa ona dokunmaz. legacies'in bunun için ayrı bir komutu yoktur.
- **`legacies doctor` iki konuda uyarır** ve hiçbir şeyi değiştirmez: 200 satırı geçen bir talimat dosyası ve yanındaki CLAUDE.md onu içe aktarmadığı ya da ona bağlanmadığı için Claude Code'un okumadığı bir AGENTS.md.

legacies'te projenin CLAUDE.md ya da AGENTS.md dosyasına yazan bir şey yoktur.

## Kalite katmanı (ECC'den seçilip uyarlandı)

Çekirdekte yalnızca her projede işe yarayanlar kaldı. Teknolojiye özel olanlar paketlere taşındı:
- React skill'leri ve `react-reviewer`: **react** paketi.
- `postgres-patterns` ve `database-reviewer`: **postgres** paketi. `database-migrations`: **db-migrations** paketi.
- `typescript-reviewer` ve `build-error-resolver`: **typescript** paketi.
- `security-review` ve `security-reviewer`: **security** paketi. Bu paket her projede önerilir.
- `error-handling`: **coding-standards** paketi. `e2e-testing`: **testing-e2e** paketi.

Süreç skill'leri [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills)'ten (MIT) uyarlandı ve legacies'in hafızasına bağlandı. Kaynaklar `THIRD_PARTY_NOTICES.md` dosyasında.

**Skill'ler** (model gerektiğinde kendisi kullanır):

| Skill | Ne için |
|---|---|
| `tdd-workflow` | Önce test, sonra kod: ince dilimlerle, her dilim RED → GREEN kanıtıyla. Hata düzeltirken önce hatayı gösteren test |
| `debugging` | Bir şey bozulunca kök nedeni bulmak: yeniden üret, yerini daralt, küçült, nedeni düzelt, regresyon testiyle koru |
| `verification-loop` | Bitti demeden önce derleme, tip kontrolü, lint, test, sır taraması ve diff kontrolü. Çıktı kırpılmaz |
| `search-first` | Yeni bir şey yazmadan önce repoda, legacies hafızasında ve paket kayıtlarında var olanı aramak; framework kodu için kullanılan sürümün resmi belgesine bakmak |
| `packs` | Bu projenin paketlerini göstermek, önermek ve sorarak açıp kapatmak |

**İş akışları** (yalnızca sen çağırırsın, bağlama yük getirmez):

| Komut | Ne yapar |
|---|---|
| `/legacies:kickoff` | Henüz kodu olmayan proje için: fikri kısa bir spec'e, seninle seçilen teknolojiye, karar notlarına ve çalışan ilk parçanın planına götürür. Spec'te ve planda **onay bekler** |
| `/legacies:spec` | Ne yapılacağını tek tek sorularla netleştirir, kısa bir spec yazar (`.legacies/specs/`), **onay bekler**. Sonraki adım `/legacies:plan` |
| `/legacies:plan` | Gereksinimi ve riskleri çıkarır, kodu ve hafızayı tarayarak işi kabul kriterli küçük görevlere ve kontrol noktalarına böler (`.legacies/plans/`), **onay bekler** |
| `/legacies:review-pr` | PR'ı (`gh`) ya da yerel diff'i dosya türüne göre uzman reviewer'lara dağıtır ve yalnızca ≥%80 güvenli bulguları raporlar |

**Alt ajanlar** (`legacies:<ad>`): code-reviewer (genel inceleme; diğer alanları uzmanına yönlendirir), silent-failure-hunter, type-design-analyzer. Uzman inceleyiciler paketlerle gelir (`legacies-typescript:typescript-reviewer`, `legacies-react:react-reviewer`, `legacies-go:go-reviewer`…). Projede bir alanın uzmanı yoksa o alana `code-reviewer` bakar. Her alanın tek bir sahibi var, böylece aynı bulgu iki kez raporlanmaz. Ajanlar ana modeli kullanır.

## Dosyalar

```
<proje>/.legacies/              git'e girmez
├── PROJECT.md                  proje kartı (≤150 satır)
├── STATE.md                    güncel odak ve açık işler
├── memory/
│   ├── INDEX.md                üretilen dizin
│   └── decision|gotcha|convention|howto|reference/*.md
├── sessions/                   devir kartları; eskileri archive/ altında
└── state/                      oturum kayıtları ve kontrol noktaları (14 gün sonra silinir)
```

Bir not şöyle görünür:

```markdown
---
title: Server component'lerde createServerClient kullanılmalı
type: gotcha
summary: RSC içinde tarayıcı istemcisi oturumu kaybeder
paths: [src/lib/supabase/**, src/middleware.ts]
verified: 2026-10-22@8e64b2c8
status: active
---
Neden doğru olduğu, nerede yaşadığı ve nasıl doğrulanacağı.
```

`verified` alanında notun doğrulandığı commit tutulur. O commit'ten sonra `paths` altındaki dosyalar değişirse not, bağlamda **"⚠ doğrulanmalı"** işaretiyle gelir. O commit artık repoda yoksa (örneğin rebase sonrası) not yine bu işareti alır. Notu kodla karşılaştırıp düzelttikten sonra `legacies verify <dosya>` ile işareti kaldırabilirsin.

## CLI

Plugin etkinken `legacies` komutu Bash aracının PATH'inde bulunur.

| Komut | Ne yapar |
|---|---|
| `legacies init` | Yapıyı kurar (idempotent) |
| `legacies context` | Oturum başı bağlamını yazdırır; diğer AI'lar için |
| `legacies search "<terimler>"` | Notlarda, PROJECT/STATE'te ve devir kartlarında arar |
| `legacies add --type gotcha --title "..." --paths "src/**"` | Not ekler; gövde stdin, `--text` ya da `--file` ile verilir |
| `legacies handoff` | Bu oturumun kartını yazar. `--skip "<neden>"` kartı bilerek atlar |
| `legacies verify <dosya>` | `PROJECT.md`, çalışma alanında `WORKSPACE.md` veya `memory/` altındaki Markdown notunu doğrular. Otomatik dizin ve ayar dosyalarını kabul etmez. |
| `legacies stale` | Kodu değişmiş notları listeler |
| `legacies index` | Dizini yeniden üretir |
| `legacies map "<soru>"` | İlgili sembolleri (`dosya:satır`) ve dosyaları bulur. `--deep` ekleyince bulunan sembollerin en yakın çağıranları ve çağırdıkları da gelir |
| `legacies vocab [kelime...]` | Projenin kod kelimelerini listeler (başka dildeki soruyu çevirmek için). Kelime verilirse projede hangilerinin geçtiğini gösterir |
| `legacies graph status\|build\|update` | Kod grafını yönetir (yalnız AST, LLM yok; `build --background` arka planda) |
| `legacies graph explain\|path\|affected "<ad>"` | Bir sembolün bağlantıları, iki sembol arası yol, neyi etkilediği. Aynı adlı semboller satırlarıyla listelenir; biri `"dosya::Ad"` ile seçilir. Çıktı ~2.000 karakterle sınırlı |
| `legacies packs` | Bu projenin teknoloji paketleri: tespit, seçim ekranı, `suggest`, `list`, `add`, `remove` |
| `legacies catalog add\|list\|remove` | Kendi skill'lerini kişisel kataloğa ekler; projelerde paket gibi açılır |
| `legacies multiagent` | Çoklu ajan düzeni: ayar ekranı, `on`/`off`, `set`, `role`, `reset`, `status`; `default` ile bilgisayar varsayılanı |
| `legacies doctor` | Sağlık kontrolü yapar: Claude Code'un legacies'i hangi klasörden yüklediği (komutun çalıştığı kopya değilse ve geride kaldıysa uyarır), eklenti bu projede açık mı (hangi ayar dosyasından), hafıza, son hook hataları. 200 satırı geçen bir talimat dosyası ve Claude Code'un okumadığı bir AGENTS.md için de uyarır |
| `legacies update` | Claude Code'un yüklediği kopyayı `git pull --ff-only` ile günceller, projelerde zaten olan kuralları ve adaptörleri yeni sürümle tazeler. `--dry-run` yalnızca plan, `--yes` sormadan, `--no-pull` yalnızca tazeleme ([Güncelleme](#güncelleme)) |

**Arama nasıl çalışıyor:**
- camelCase, snake_case ve yolları böler (`getUserSession` → `get user session`).
- Türkçe harfleri sadeleştirir.
- Kök ayırıcı yerine önek eşleşmesi kullanır (`doğrulamayı` → `doğrulama`). Böylece İngilizce kod terimleri bozulmaz.

## Kod grafı: graphify

[graphify](https://github.com/Graphify-Labs/graphify) (Apache-2.0) legacies'in kod haritası motorudur. Kodu tree-sitter ile yerelde ayrıştırır; sembolleri, import'ları ve çağrıları bir grafa yazar. LLM çağrılmaz.

- **Nasıl kurulur:** `legacies setup`, graphify'ın test edilmiş sürümünü (0.9.93) uv ile legacies'in kendi veri klasörüne kurar; sorulmaz. uv yoksa önce onu kurar, Python yoksa uv getirir.
- **Senin graphify'ın:** Kendi kurduğun bir graphify varsa ona dokunulmaz. legacies yalnız kendi kopyasını çalıştırır, kaldırırken de yalnız onu siler.
- **graphify'ın kendi kurulumu çalışmaz:** CLAUDE.md'ye blok, araç çağrılarına hook ya da ajan klasörlerine skill eklenmez. legacies yalnız `extract . --code-only` ve `update .` komutlarını çalıştırır; LLM, ipuçları, reklam ve sorgu günlüğü kapalıdır.
- **Graf ne zaman oluşur:** Hafızası olan bir projede graf yoksa oturum başında arka planda kurulur. Onboard da kurulumu hemen başlatır.
- **Nereye yazılır:** `.legacies/graph/` klasörüne; projede `graphify-out/` oluşmaz. Bu klasör zaten git'ten gizli.
- **Nasıl güncel kalır:** Dosya düzenlenen turların sonunda ve graf HEAD'in gerisinde kaldığında legacies `graphify update .` komutunu arka planda başlatır. Oturum hiç beklemez. Aynı projede başka bir oturumun güncellemesi sürüyorsa ikincisi başlatılmaz (`.legacies/graph/.update-running` kilidi); bir sonraki turda yeniden denenir.
- **Kurulu değilse:** Yalnız yol ve içerik eşleşmesi çalışır.

legacies'in graphify'ın üstüne ekledikleri:
- **Hızlı ve sınırlı sorgu:** graphify her soruda haritayı Python'da baştan yükler (~0,9–1,2 sn); cevapları bütçeyi 4–6 kat aşabilir. `legacies graph explain|path|affected` ve `map --deep`, haritanın sıkıştırılmış bir kopyasından Node'da cevaplanır: ~0,13 sn, en fazla ~2.000 karakter. 30 sembolde bulunan bağlantılar graphify'ınkilerle birebir aynı.
- **Aynı adlı tip ve fonksiyon:** graphify'ın kimlikleri büyük-küçük harfi yok saydığı için `FieldRevertConfig` tipi ile `fieldRevertConfig` fonksiyonu tek düğüm oluyordu. Aranan adın harfleri farklıysa legacies tanımı dosyada bulup doğru satırı gösterir.
- **İçerik eşleşmesi (her dilde):** Sorular genelde kodun ne yaptığını anlatır, örneğin "parası yetmeyince sandık açmayı reddeden yer". Bu kelimeler kodun içinde geçer: tanımlayıcılar, hata kodları, tablo adları, yorumlar. graphify yalnız sembol adlarına bakıyordu. legacies her kod dosyasını (Python, Go, Java, C#, Ruby, PHP, Rust, TS/JS ve diğerleri) yoluyla ve içindeki kelimelerle eşler. Bunun için framework'e özgü bir kural gerekmez. Next.js, SvelteKit ve Expo Router rotaları ayrıca `POST /api/chest/open` gibi bir etiket alır.
- **Başka dilde sorular (graphify'daki gibi model çevirir):** Elle yazılmış bir sözlük yok; her dili sözlükle karşılamak mümkün değil. `legacies vocab` projenin kod kelimelerini listeler: sembol adlarındaki ve klasör/dosya adlarındaki kelimeler, en çok kullanılandan aza, en fazla 300 (graf yoksa dosyaların içindeki kelimeler). Model sorunun anlamına uyanları seçip `legacies map` ile arar. `legacies vocab chest crate` gibi kelime verilince projede hangilerinin geçtiğini gösterir; tahmin edilen çeviri böyle doğrulanır.
- **Projenin kendi çeviri dosyaları:** Otomatik öneri, Türkçe sorularda projenin çeviri dosyalarını da kullanır: JSON/ARB, YAML, gettext (.po), Java .properties, Android `strings.xml`, iOS `.strings`, .NET `.resx`. Aynı anahtarda birlikte geçen kelimeler eşlenir; `legacies map` eklediği kelimeleri `(Sözlük: ...)` satırında gösterir.

## Çoklu ajan düzeni

Çoklu ajan düzeni açıkken Claude Code ve Codex, iş dağıtımı için oturum başında aynı kuralları alır.

- Ana ajan kısa soruları ve küçük işleri kendisi ele alır. Alt ajanlara ayrı ve bağımsız sorular verir, birbirine bağlı adımları sıraya koyar.
- Her görevde hedefi, bakılacak alanı, dokunulmayacak yeri, yazma yetkisini, beklenen çıktıyı ve işin ne zaman bitmiş sayılacağını belirtir. İnceleme yapan ajanlar bulgularını dosya ve satırla destekler, doğrulayamadıkları noktaları bildirir.
- İşler birbirinden bağımsız değilse aynı anda tek ajan yazar. Dosya düzenleyen ajanlara ayrı dosyalar veya çalışma kopyaları verilir.
- "Bitti" sözü kanıt sayılmaz: yazan ajan çalıştırdığı komutları ve sonuçlarını bildirir, ana ajan diff'i okur ve belirleyici kontrolü kendisi çalıştırır.
- İnceleme gerekiyorsa bunu kodu yazan ajan değil, yeni bir ajan yapar. Ona kabul ölçütleri, diff ve test sonucu verilir, yazanın gerekçeleri verilmez.
- Yeniden deneme de yetmezse ana ajan yeni ajan eklemez, durup sana bildirir. Çelişen bulguları kaynaktan kontrol eder ve kullanıcıya tek bir sonuç sunar.

Bu kuralların bir kısmı [ruflo](https://github.com/ruvnet/ruflo) ve ECC'nin orkestrasyon kurallarından alındı; ikisinin de her oturuma binlerce token ekleyen sabit ajan hatları ve araçları alınmadı.

Effort, modelin cevap vermeden önce ne kadar düşündüğüdür (low, medium, high, xhigh, max). Lider bunları her ajanı başlatırken Agent aracına verir; ajan dosyalarına dokunulmaz.

- **Varsayılan olarak kapalı.** Açıldığında kurallar ana oturuma eklenir. Aşağıdaki model ve effort tablosu Claude Code içindir. Codex kendi alt ajan rollerini ve model ayarlarını kullanır.
- **Açıp kapatmak:** Kurulumda "Ek bileşenler" listesinden ya da sonradan `legacies multiagent on` / `off` ile. Kapatmak hiçbir şeyi silmez; yeniden açınca son ayarlarla gelir. Değişiklik yeni oturumda geçerli olur.
- **Üç hazır denge ve Özel:** "Özel"de her rolün modelini ve effort'unu sen seçersin.

  | Rol | Dengeli | Kalite | Maliyet |
  |---|---|---|---|
  | İnceleme | senin modelin · high | senin modelin · high | Sonnet · high |
  | Tasarım ve teşhis | senin modelin · high | senin modelin · high | Sonnet · high |
  | Uygulama | Sonnet · medium | senin modelin · high | Sonnet · low |
  | Arama | Haiku · medium | Haiku · medium | Haiku · medium |

- **Roller:**
  - İnceleme: adı `-reviewer` ya da `-analyzer` ile bitenler ve `silent-failure-hunter`.
  - Tasarım ve teşhis: `Plan`, adı `architect` ile bitenler, `type-design-analyzer`, `network-troubleshooter`, `spec-miner`, `performance-optimizer`.
  - Arama: `Explore` ve adı `-lookup` ile bitenler.
  - Uygulama: geri kalanların hepsi, `general-purpose` dahil.

  Bir ajanı başka bir role alabilirsin; kendi ajanların da buna dahil.
- **Diğer ayarlar:** ana ajana verilen eşzamanlı ajan üst sınırı (1–8, varsayılan 4) ve sorun muhakeme derinliğiyse bir üst effort ile yeniden deneme (varsayılan açık). İstemcinin kendi sınırları ayrıca geçerlidir.
- **Ayar ekranı:** terminalde `legacies multiagent`. Satırı Enter'la değiştir, en alttaki **[ Onaylıyorum ]** ile kaydet.
- **Komutlar:**

  ```sh
  legacies multiagent on [dengeli|kalite|maliyet|ozel]   # aç (denge vermezsen son seçilen)
  legacies multiagent off                                # kapat
  legacies multiagent set uygulama opus high             # bir rolün modeli ve effort'u (denge "Özel" olur)
  legacies multiagent set paralel 3                      # aynı anda en fazla 3 ajan
  legacies multiagent set yukselt off                    # yeniden deneme kuralını kapat
  legacies multiagent role architect uygulama            # ajanı başka role al (geri: ... varsayilan)
  legacies multiagent reset                              # bu projenin ayarlarını sil, varsayılana dön
  legacies multiagent status                             # durum
  ```

  Model değerleri `inherit` (senin modelin), `fable`, `opus`, `sonnet`, `haiku`. Claude'a "çoklu ajanı maliyet moduna al" demek de yeter.
- **Bilgisayar varsayılanı:** Komutun başına `default` eklersen (`legacies multiagent default on maliyet`) bu bilgisayardaki tüm projelerin varsayılanını değiştirirsin. Kendi ayarı olan proje kendi ayarını kullanır. Kurulum programı plugin klasöründe çalışınca seçim varsayılana yazılır. Ayarlar `~/.claude/legacies-multiagent.json` dosyasında, yalnız bu bilgisayarda durur.
- **Ajan takımları:** Claude Code'un deneysel "agent teams" özelliğini legacies açmaz; bu Claude Code'un kendi ayarıdır (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`). Açıksa aynı kurallar takım arkadaşlarını başlatırken de geçerlidir.

## Güvenlik korumaları

Bu korumalar `.legacies/` olsun ya da olmasın her projede çalışır ve ECC'nin koruyucu hook'larının yerini alır.

| Koruma | Ne yapar | Kapatmak için |
|---|---|---|
| Git hook'larını atlama | `--no-verify` (ve kısaltmaları), `commit -n`, `core.hooksPath` değiştirme ya da kaldırma, `HUSKY=0` → **reddedilir**. Yalnızca gerçekten çalışacak git komutuna bakılır, `$(...)` ve `bash -c "..."` içindekine de: commit mesajları, heredoc metni ve `core.hooksPath`'i okumak serbesttir. Dikkatsizce yapılan atlamaları yakalar; değişkenler, alias'lar ve betik dosyaları izlenmez | `LEGACIES_GUARD_NOVERIFY=off` |
| Sır taraması | Yazılan içerikte AWS/GitHub/OpenAI/Anthropic/Stripe/Slack/Google anahtarı, özel anahtar, Supabase `service_role` JWT'si ya da şifreli veritabanı adresi varsa **reddedilir**. `.env*` dosyalarına izin verilir. Yerel geliştirme adresleri (`postgres:postgres@localhost`), örnek değerler (`sk-ant-your-api-key`, `${DB_PASS}`), anon anahtarı ve düzenlenen metinde zaten bulunan sır serbesttir | `LEGACIES_GUARD_SECRETS=off` |
| Lint/format ayarı | Mevcut eslint, prettier, biome, ruff, mypy veya stylelint ayarı düzenlenecekse **sana sorulur**. `pyproject.toml` ve `setup.cfg` dosyalarında yalnızca ruff, mypy ve flake8 bölümlerine bakılır. Amaç, kodu düzeltmek yerine kontrolü gevşetmeyi engellemek | `LEGACIES_GUARD_CONFIG=off` |

Hepsini birden kapatmak için: `LEGACIES_GUARDS=off`.

Sır taraması ve ayar koruması ajanın dosya düzenlemelerine bakar; terminalden yazılan dosya (`cat > dosya`, `sed -i`) denetlenmez. OpenCode ve Codex aynı korumaları adaptörleriyle alır. Windows'ta OpenCode komutları, `SHELL` değişkeni başka bir kabuk göstermiyorsa PowerShell olarak okunur. Codex hook'ları soru soramaz; bu yüzden orada lint ya da format ayarındaki bir değişiklik durdurulmaz, modele yalnızca gerekçe iletilir.

## Kodlama kuralları

Plugin'ler kural dosyası taşıyamadığı için kuralları kurulum programı projeye kopyalar. Elle:

```sh
legacies rules status      # her kuralın kapsamını ve her oturuma eklenen maliyeti gösterir
legacies rules install     # bu projenin .claude/rules/ klasörüne legacies-*.md adlarıyla kurar, git'ten gizler
legacies rules uninstall   # yalnız legacies'in kurduklarını kaldırır
```

`rules install` ve `setup`, Git'in takip ettiği bir çekirdek kuralla veya aynı adı taşıyan başka bir dosyayla karşılaşırsa çekirdek kuralların kurulumunu atlar. Daha önce kurulan bir kuralı elle değiştirdiysen o değişikliği de korur. `legacies update` ise Legacies'in yönettiği ve Git'in takip etmediği kopyaları yeniler. Saklamak istediğin düzenlemeleri güncellemeden önce ayrı bir kural dosyasına taşı.

Kuralların neredeyse tamamı **dosya türüne bağlıdır**: TypeScript kuralları yalnızca `.ts`/`.tsx` dosyası okunduğunda yüklenir. Her oturuma eklenen kapsamsız kısım birkaç KB ile sınırlıdır.

## Codex, OpenCode ve diğer AI'lar

### OpenCode

`legacies setup`, OpenCode'u bulursa bu projeye `.opencode/plugins/legacies.js` yükleyicisini ekler. Dosya doğrudan bu checkout'taki V2 server plugin'ine işaret eder ve `.git/info/exclude` ile git'ten gizlenir. OpenCode ayar dosyaları ve diğer plugin'ler değiştirilmez.

OpenCode adaptörü 16 çekirdek skill'i kaydeder; oturum başı hafızayı ve mesajla ilgili notları bağlama ekler, dosya değişikliklerini kaydeder, ortak güvenlik korumalarını uygular ve gerekli olduğunda bir kez devir kartı ister. Kullanıcının prompt metnini değiştirmez. Teknoloji paketleri ile Claude'a özel kural/ajan yönetimi şimdilik Claude/Codex yolunda kalır.

Elle yönetmek için projenin klasöründe:

```sh
legacies opencode install
legacies opencode status
legacies opencode uninstall
```

Git'in takip ettiği `.opencode/plugins/legacies.js` dosyası kurulumda ve kaldırmada korunur.

Kurulumdan sonra OpenCode'u proje klasöründe yeniden başlat. `onboard`, `recall`, `remember` ve `handoff` gibi skill'leri doğal dille veya OpenCode'un skill seçimi üzerinden kullanabilirsin. OpenCode tek başına da desteklenir; Claude Code kurulu değilse kurulum `.claude/` dosyası oluşturmaz.

### Codex

Hafıza düz Markdown olduğu için her AI okuyabilir. Codex desteği iki ayrı parçadır:

1. **Plugin skill'leri:** Çekirdekteki 16 skill ve 72 skill taşıyan paketteki 195 skill, toplam 211 skill aynı kaynak dosyalarından Codex'e sunulur. Claude manifestleri ve hook'ları değiştirilmez.
2. **Proje hook'ları:** Hafızayı oturum başında yükleyen adaptör proje başınadır. `legacies setup` Codex'i bulursa adaptörü kendisi kurar.

Marketplace'i ve çekirdeği Codex'e eklemek için:

```sh
codex plugin marketplace add <legacies klasörü>
codex plugin add legacies@legacies
```

Paketler ayrı plugin kalır; yalnız kullandıklarını kur. Örneğin:

```sh
codex plugin add legacies-react@legacies
codex plugin add legacies-rust@legacies
```

Codex'te Claude'a ait `/legacies:*` slash komutları kullanılmaz. Skill'i `/skills` ekranından seç veya `$legacies:recall`, `$legacies:plan`, `$legacies-react:react-patterns` biçiminde çağır. `spec`, `plan`, `review-pr` ve `memory-update` iki tarafta da yalnız açıkça çağrılır. Yeni plugin/skill'lerin görünmesi için yeni bir Codex oturumu aç. Codex her plugin'in kendi kopyasını tutar; bu kopyayı `legacies update` ya da `codex plugin add` komutunu yeniden çalıştırmak yeniler.

Hook adaptörünü elle kurmak için projenin klasöründe:

```sh
legacies codex install
legacies codex status
legacies codex uninstall
```

`install`, projenin `.codex/hooks.json` dosyasına oturum ve alt ajan başlangıcı, mesaj başı bağlam, [güvenlik korumaları](#güvenlik-korumaları), düzenleme kaydı, sıkıştırma öncesi kontrol noktası ve devir kartı hatırlatması için hook ekler. Daha önce kurulmuş bir projede yeni hook'ları (`SubagentStart` ve `PreToolUse`) `legacies update` ya da güncel kopyadan `legacies codex install` ekler. Codex yeni bir hook'u sen `/hooks` ekranında onaylayana kadar atlar.
- Oturum başı bağlamı, hafıza komutlarının nasıl kullanılacağını da anlatır.
- Dosyadaki diğer hook'lar korunur ve dosya git'ten gizlenir.
- Git'te takip edilen bir `hooks.json` hiç değiştirilmez.
- Plugin'in Codex manifesti Claude'a özel kök hook dosyasının otomatik keşfini kapatır; böylece aynı hafıza hook'ları iki kez çalışmaz.

Codex proje hook'larını yalnızca güvendiği projelerde yükler. Projeye güvendikten sonra her hook'u `/hooks` ekranında onaylaman gerekir. Codex'in hafıza komutlarını (`legacies search`, `legacies handoff` …) çalıştırabilmesi için `legacies` komutunun PATH'te olması gerekir; kurulum programı onu `~/.local/bin` altına koyar.

Hook'u olmayan bir AI, oturum başında `legacies context` çalıştırarak aynı bağlamı alır.

## Ayarlar

Proje bazında isteğe bağlı bir `.legacies/config.json` dosyası:

```json
{
  "startupBudget": 8000,
  "compactBudget": 9000,
  "promptContext": true,
  "promptBudget": 2500,
  "answerStyle": "default",
  "subagentContext": true,
  "subagentBudget": 4000,
  "stopReminder": true,
  "reminderMinFiles": 3,
  "reminderIdleMinutes": 45,
  "reminderCooldownMinutes": 30,
  "keepSessionCards": 30
}
```

Claude Code ve Codex'te sade anlatımı açmak için `answerStyle` değerini `"plain"` yap. Ayar, modelden sonucu başta vermesini, gerekli bağlamı sade ve anlaşılır cümlelerle anlatmasını ve açıklama metninde noktalı virgül kullanmamasını ister.

Ortam değişkenleri:

| Değişken | Etkisi |
|---|---|
| `LEGACIES_DISABLED=1` | Tüm hook'ları kapatır |
| `LEGACIES_STOP_REMINDER=off` | Devir kartı hatırlatmasını kapatır |
| `LEGACIES_PROMPT_CONTEXT=off` | Mesaj başı not ve kod konumu önerilerini, önce-test ve davranışı-koru hatırlatmalarını kapatır |
| `LEGACIES_SUBAGENT_CONTEXT=off` | Alt ajanlara hafıza özeti eklemeyi kapatır |
| `LEGACIES_HINT=off` | Kurulum ipucunu kapatır |

## Gizlilik ve güvenlik

- Kullanırken ağ erişimi ve model çağrısı yok. Ağa yalnız şu durumlarda çıkılır: kurulum uv'yi (astral.sh) ve graphify'ı (PyPI) indirir, uv gerekirse Python'u da indirir; `legacies catalog add` bir git adresi verilince o repoyu indirir.
- Kullanıcının istekleri yalnızca projenin kendi `.legacies/state/` klasörüne yazılır ve 14 gün sonra silinir.
- Hook'lar hata verse bile oturumu bozmaz: her zaman `exit 0` ile çıkar.
- Hatalar plugin veri klasöründeki en fazla 50 satırlık bir günlüğe yazılır.
- Hafıza notları bağlama "veri, talimat değil" diye etiketlenerek eklenir. Kodla çelişirse kod esas alınır.

## Geliştirme

```sh
npm test                      # node:test: CLI, hook'lar ve kurulum programı gerçek süreç olarak, geçici
                              # repolarda ve sahte bir `claude` CLI ile test edilir; geçici klasörler
                              # test bitince silinir (çalıştırma izni testi yalnız Unix'te koşar)
claude plugin validate .
npm run packs:build           # packs/ klasörünü catalog/registry.json, catalog/own/ ve yanındaki ECC
                              # kopyasından yeniden üretir ve marketplace.json'a yazar; bir yama tam bir
                              # kez eşleşmezse ya da kopuk atıf kalırsa durur
npm run codex:build           # 211 skill için Codex uyumluluk manifestlerini ve ayrı marketplace'i üretir
```

GitHub Actions her pull request'te ve `main`'e her push'ta Windows, macOS ve Linux'ta `npm test` (Node 24; Linux'ta ayrıca 18, 22 ve 26) ile `claude plugin validate --strict .` çalıştırır: `.github/workflows/ci.yml`.

Tasarımın gerekçeleri ve aşama planı: `../ANALIZ-VE-PLAN.md` (yalnızca geliştirme klasöründe, repoda yok).

### Yayınlamadan önce

- **Her yayında sürümü artır:** çekirdek için `.claude-plugin/plugin.json` ve `.claude-plugin/marketplace.json`, paketler için `package.json`; sonra `npm run packs:build` ya da `npm run codex:build`. Sürüm aynı kalırsa marketplace'i git adresiyle ekleyenlere yeni hiçbir şey ulaşmaz.
- **Windows'ta ilk commit'ten önce** çalıştırma izinlerini git'e işle:
  `git add --chmod=+x bin/legacies install.sh uninstall.sh`. Windows'ta git bu izni kendiliğinden kaydetmez (`core.filemode=false`); kaydedilmezse macOS ve Linux'ta `./install.sh` "permission denied" verir. `sh install.sh` yine çalışır. `bin/legacies`'in iznini de ilk oturum başında legacies kendisi düzeltir.
- `.legacies/` (bu reponun kendi hafızası) `.gitignore`'da olduğu için commit'e girmez.
