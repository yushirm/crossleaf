"""Bibliographic discovery from reviewed publisher indexes."""

import hashlib
from html.parser import HTMLParser
import re
import unicodedata
from urllib.parse import unquote, urldefrag, urljoin, urlsplit

AUTHOR = "Swami Sivananda"
DLS = "https://www.dlshq.org"
SA = "https://sivananda.dls.org.za"
SA_SHOP = "https://worldshop.sivananda.dls.org.za"
KRISHNANANDA = "https://www.swami-krishnananda.org"
YOGA_VIDYA = "https://www.yoga-vidya.de"
GERMAN_INDEX = YOGA_VIDYA + "/yoga-buch/sivananda/"
FESTIVALS = GERMAN_INDEX + "feste-und-fasten/"
FESTIVALS_RIGHTS = FESTIVALS + "vorwort-des-deutschen-herausgebers/"
GERMAN_AUTOBIOGRAPHY = YOGA_VIDYA + "/fileadmin/yv/onlinebuecher_pdf/Autobiographie-SwamiSivananda.pdf"
HISTORICAL_BIBLIOGRAPHY = (
    "https://venkatesalibrary.wordpress.com/wp-content/uploads/2014/10/complete-works-of-swami-sivananda.pdf"
)
DOWNLOADS = DLS + "/download/"
CATALOGUE = DLS + "/catalogue/dls-catalogue.html"
COMPLETE = DLS + "/books/complete-works-of-swami-sivananda/"
SPANISH_INDEX = DLS + "/spanish/index_sp.htm"
MOKSHA = KRISHNANANDA + "/moksha_00.html"
SA_FREE = SA_SHOP + "/product-category/free-pdfs/"
ORIGINS = {DLS, SA, SA_SHOP, KRISHNANANDA, YOGA_VIDYA}
INDIA_PUBLISHER = "The Divine Life Society"
SA_PUBLISHER = "Divine Life Society of South Africa"
FORMATS = {"html", "pdf", "epub", "mobi", "zip"}
LINK_REPAIRS = {
    DLS + "/download/vani.zip": DLS + "/download2/vani.zip",
    DLS + "/download/vani/vani.htm": DLS + "/download2/vani/vani.htm",
    DLS + "/spanish/life_and_teachings_of_lord_jesus_sp":
        DLS + "/spanish/life_and_teachings_of_lord_jesus_sp.htm",
}

# Only align spellings and alternate titles supported by the publisher listings.
ALIASES = {
    "bhagavad gita transliteration and translation": "bhagavad gita",
    "how to get vairagya dispassion": "how to get vairagya",
    "sendero fácil para la experiencia de dios": "sendero fácil hacia la experiencia de dios",
}

HISTORICAL_ALIASES = {
    "analects of sivananda": "analects of swami sivananda",
    "ananda lahari": "ananda lahari the blissful wave",
    "blood pressure": "blood pressure its cause and cure",
    "boon to diabetics": "a boon to diabetics",
    "brahma sutras i and ii": "brahma sutras",
    "divine life drama": "divine life a drama",
    "divine treasure": "divine treasure of sri swami sivananda",
    "essays on philosophy": "essays in philosophy",
    "gita for the blind": "bhagavad gita for the blind",
    "guru tattwa": "guru tattva",
    "idol worship": "philosophy and significance of idol worship",
    "illuminating teachings": "illuminating teachings of swami sivananda",
    "lectures on yoga vedanta": "lectures on yoga and vedanta",
    "lives of saints i and ii": "lives of saints",
    "moral and spiritual regeneration": "moral and spiritual regeneration of the world",
    "principal upanishads i and ii": "principal upanishads",
    "sadhana": "sadhana hardbound",
    "saint alavandar": "saint alavandar or the kings quest of god",
    "sarvagita sara": "sarva gita sara",
    "sermonettes of sivananda": "sermonettes of swami sivananda",
    "sivananda upanishad": "sivananda upanishad part i",
    "srimad bhagavad gita": "bhagavad gita",
    "stories from mahabharata": "stories from the mahabharata",
    "stories from yogavasishtha": "stories from the yoga vasishtha",
    "swara yoga": "svara yoga",
    "upanishad for busy people": "upanishads for busy people",
    "yoga vedanta sutras i and ii": "yoga vedanta sutras",
}

# These roles are supported by the download index or by the source editions.
ROLES = {
    "a great guru and his ideal disciple": ("letters", "author"),
    "all about hinduism": ("original_work", "author"),
    "autobiography of swami sivananda": ("autobiography", "author"),
    "bhagavad gita": ("translation", "translator"),
    "bhagavad gita for busy people": ("abridgment", "translator"),
    "brahma sutras": ("translation_and_commentary", "translator_and_commentator"),
    "god exists": ("compilation", "source_author"),
    "guru bhakti yoga": ("compilation", "source_author"),
    "kingly science kingly secret": ("compilation", "source_author"),
    "daily readings": ("compilation", "source_author"),
    "moksha gita": ("original_work", "author"),
    "pocket prayer book": ("compilation", "contributor_and_adviser"),
    "sivananda gita": ("epistolary_autobiography", "author"),
    "sivananda vani": ("letters", "author"),
    "thought power": ("original_work", "author"),
    "thus awakens swami sivananda": ("compilation", "source_author"),
}

GITA_WORKS = {"bhagavad gita for busy people", "kingly science kingly secret"}


def clean(text):
    return " ".join(text.split())


class Markup(HTMLParser):
    """Collect visible text and anchors. Never fetch markup or its dependencies."""

    def __init__(self, markup):
        super().__init__(convert_charrefs=True)
        self.text = []
        self.links = []
        self.frames = []
        self.anchor = None
        self.hidden = None
        self.feed(markup)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "template"}:
            self.hidden = tag
        elif not self.hidden and tag == "a":
            href = dict(attrs).get("href")
            self.anchor = (href, []) if href else None
        elif not self.hidden and tag == "frame":
            self.frames.append(dict(attrs).get("src"))
        elif tag in {"br", "p", "div", "li", "h1", "h2", "h3", "tr"}:
            self.text.append("\n")

    def handle_endtag(self, tag):
        if tag == self.hidden:
            self.hidden = None
        elif tag == "a" and self.anchor:
            href, label = self.anchor
            self.links.append((href, clean("".join(label))))
            self.anchor = None
        elif tag in {"p", "div", "li", "h1", "h2", "h3", "tr"}:
            self.text.append("\n")

    def handle_data(self, data):
        if self.hidden:
            return
        self.text.append(data)
        if self.anchor:
            self.anchor[1].append(data)

    @property
    def lines(self):
        return [line for part in "".join(self.text).splitlines() if (line := clean(part))]


def blocks(tag, markup):
    return re.findall(rf"<{tag}\b[^>]*>(.*?)</{tag}\s*>", markup, re.I | re.S)


def visible(markup):
    return " ".join(Markup(markup).lines)


def title_key(title):
    title = unicodedata.normalize("NFKC", title).casefold().replace("&", " and ")
    title = re.sub(r"['’]", "", title)
    # Keep letters and combining signs in Indic titles.
    key = clean("".join(char if unicodedata.category(char)[0] in "LMN" else " " for char in title))
    key = key.removeprefix("the ")
    return ALIASES.get(key, key)


def stable_id(prefix, key):
    return f"{prefix}-{hashlib.sha256(key.encode('utf-8')).hexdigest()[:24]}"


def url_format(url):
    suffix = unquote(urlsplit(url).path).rpartition(".")[2].lower()
    return "html" if suffix in {"htm", "html"} else suffix if suffix in FORMATS else None


def book_record(title, source_url, publisher, language, variant, availability, *,
                code=None, attributions=None):
    key = title_key(title)
    kind, role = ROLES.get(key, (None, "author"))
    work_id = stable_id("work", key)
    work = {"id": work_id, "title": title, "author": AUTHOR, "kind": kind, "author_role": role}
    if key in GITA_WORKS:
        work["scripture_subject"] = "Bhagavad Gita"
    edition_key = f"{work_id}|{publisher}|{language}|{code or variant}"
    edition = {
        "id": stable_id("edition", edition_key),
        "work_id": work_id,
        "title": title,
        "language": language,
        "publisher": publisher,
        "publication_date": None,
        "variant": variant,
        "catalogue_code": code,
        "source_urls": [source_url],
        "availability": availability,
        "rights": {
            "local_access": "publisher_offers_free_access" if availability == "direct" else None,
            "public_redistribution": "unreviewed",
        },
    }
    if attributions:
        edition["attributions"] = attributions
    return work, edition


def file_record(edition, url, source_url, fmt):
    record = {
        "id": stable_id("file", url),
        "edition_id": edition["id"],
        "source_url": source_url,
        "download_url": LINK_REPAIRS.get(url, url),
        "format": fmt,
    }
    if url in LINK_REPAIRS:
        record["listed_url"] = url
    if url == DLS + "/download/vani/vani.htm":
        record["representation"] = "frameset"
    return record


def india_downloads(markup, source_url=DOWNLOADS):
    # Only the Sivananda list, between its heading and the first author list end.
    match = re.search(
        r"<h3\b[^>]*>((?:(?!</h3>).)*Swami Sivanandaji Maharaj.*?)</h3>\s*<ol\b[^>]*>(.*?)</ol>",
        markup, re.I | re.S,
    )
    if not match:
        raise ValueError("Sri Swami Sivanandaji Maharaj download section is missing")
    for row in blocks("li", match[2]):
        names = blocks("strong", row) or blocks("b", row)
        if not names:
            continue
        title = visible(names[0])
        anchor = re.search(r'<(?:a\s+name|p\s+id)=["\']([^"\']+)["\']', row, re.I)
        source = source_url + "#" + anchor[1] if anchor else source_url
        standard, *alternate = re.split(
            r"Formats\s*\(Without Hatha Yogic Illustrations\)\s*:", row, maxsplit=1, flags=re.I
        )
        for section, variant in zip(
            [standard, *alternate], ["web release", "without Hatha Yogic illustrations"]
        ):
            work, edition = book_record(title, source, INDIA_PUBLISHER, "English", variant, "direct")
            if title_key(title) == "guru bhakti yoga":
                edition["rights"].update({
                    "public_redistribution": "publisher_restricts_other_sites",
                    "evidence_url": DLS + "/download/guru-bhakti-yoga/",
                })
            elif title_key(title) == "self knowledge":
                edition["rights"]["notice_url"] = DLS + "/download/self-knowledge/"
            files = []
            referrals = []
            for href, label in Markup(section).links:
                url = urldefrag(urljoin(source_url, href)).url
                fmt = label.strip().removeprefix(".").lower()
                parts = urlsplit(url)
                if fmt in FORMATS and parts.netloc == urlsplit(source_url).netloc:
                    if parts.path.startswith(("/download/", "/download2/")):
                        files.append(file_record(edition, url, source, fmt))
                elif url.startswith(KRISHNANANDA + "/") and title_key(title) == "brahma sutras":
                    referrals.append(url)
            if files or referrals:
                yield work, edition, files, referrals


def brahma_downloads(markup, source_url):
    titles = blocks("title", markup)
    if not titles or "brahma sutras by swami sivananda" not in visible(titles[0]).casefold():
        raise ValueError("Brahma Sutras attribution is missing")
    work, edition = book_record("Brahma Sutras", source_url, INDIA_PUBLISHER, "English",
                                "Krishnananda site release", "direct")
    files = []
    for href, label in Markup(markup).links:
        url = urldefrag(urljoin(source_url, href)).url
        fmt = url_format(url)
        if urlsplit(url).netloc != urlsplit(source_url).netloc:
            continue
        if fmt in {"pdf", "epub"} and "of this book" in label.lower():
            files.append(file_record(edition, url, source_url, fmt))
    if not files:
        raise ValueError("Brahma Sutras full-book files are missing")
    return work, edition, files, []


def moksha_downloads(markup, source_url):
    titles = blocks("title", markup)
    if not titles or "moksha gita by swami sivananda" not in visible(titles[0]).casefold():
        raise ValueError("Moksha Gita attribution is missing")
    options = {
        "pdf of this book": "English",
        "epub of this book": "English",
        "pdf french translation": "French",
        "pdf spanish translation": "Spanish",
    }
    records = {}
    for href, label in Markup(markup).links:
        url = urldefrag(urljoin(source_url, href)).url
        if label.lower() not in options or not url.startswith(KRISHNANANDA + "/"):
            continue
        fmt = url_format(url)
        if fmt not in {"pdf", "epub"}:
            continue
        language = options[label.lower()]
        if language not in records:
            work, edition = book_record(
                "Moksha Gita", source_url, INDIA_PUBLISHER, language, "with Krishnananda commentary",
                "direct", attributions={"commentator": "Swami Krishnananda"},
            )
            edition["kind"] = "commentary_edition" if language == "English" else "translation"
            records[language] = work, edition, [], []
        _, edition, files, _ = records[language]
        files.append(file_record(edition, url, source_url, fmt))
    if not records:
        raise ValueError("No Moksha Gita full-book links found")
    return records.values()


SPANISH_WORKS = {
    "how_to_get_sound_sleep_sp": "How to Get Sound Sleep",
    "vairagya_sp": "How to Get Vairagya (Dispassion)",
    "cien_anios_sp": "How to Live Hundred Years",
    "lord_shiva_and_his_worship_sp": "Lord Siva and His Worship",
    "ensenanzas_eticas_sp": "Ethical Teachings",
    "esencia_del_ramayana_sp": "Essence of Ramayana",
    "guru_bhakti_yoga_sp": "Guru-Bhakti Yoga",
    "anger_sp": "Conquest of Anger",
    "conquest_fear_sp": "Conquest of Fear",
    "essence_yoga_sp": "Essence of Yoga",
    "lecciones_espirituales_sp": "Spiritual Lessons",
    "lecturas_diarias_sp": "Daily Readings",
    "precepts_for_practice_sp": "Precepts for Practice",
    "puedorespondereso_sp": "May I Answer That?",
    "satsanga_y_svadhyaya_sp": "Satsanga and Svadhyaya",
    "sendero_facil_sp": "Easy Path to God-Realisation",
    "lordkrishna_sp": "Lord Krishna, His Lilas and Teachings",
    "vedanta_para_principiantes_sp": "Vedanta for Beginners",
    "vidadivina_sp": "Divine Life for Children",
    "life_and_teachings_of_lord_jesus_sp": "Life and Teachings of Lord Jesus",
    "yogaparaoccidente_sp": "Yoga for the West",
}


def spanish_downloads(markup, source_url):
    headings = re.split(r"LIBROS DE SWAMI SIVANANDA|LIBROS DE SWAMI VENKATESHANANDA", markup, maxsplit=2)
    if len(headings) != 3:
        raise ValueError("Spanish publisher index has no identifiable Sivananda book section")
    for href, title in Markup(headings[1]).links:
        url = urldefrag(urljoin(source_url, href)).url
        if not url.startswith(DLS + "/spanish/"):
            continue
        stem = urlsplit(url).path.rsplit("/", 1)[-1].removesuffix(".htm")
        if stem not in SPANISH_WORKS:
            continue
        work, edition = book_record(SPANISH_WORKS[stem], source_url, INDIA_PUBLISHER, "Spanish",
                                    "Spanish web translation", "direct")
        edition.update(title=title, kind="translation")
        yield work, edition, [file_record(edition, url, source_url, "html")], []


def india_catalogue(markup, source_url=CATALOGUE):
    for section in blocks("section", markup):
        headings = blocks("h2", section)
        if not headings or not visible(headings[0]).startswith("Swami Sivananda"):
            continue
        for row in blocks("article", section):
            titles = blocks("h3", row)
            code = re.search(r'<span class="code">([^<]+)</span>', row)
            language = re.search(r'<div class="meta">Language:\s*([^<]+)</div>', row)
            if not titles or not code:
                raise ValueError("Unexpected row in the Swami Sivananda publisher catalogue")
            title = visible(titles[0])
            language = clean(language[1]) if language else None
            detail = next((href for href, label in Markup(row).links if label == "More Information"), None)
            if detail:
                detail = urljoin(source_url, detail).replace("http://www.dlshq.org/", DLS + "/", 1)
            catalogue_code = clean(code[1])
            attributions = {"commentator": "Swami Krishnananda"} if catalogue_code == "ES102" else None
            work, edition = book_record(title, source_url, INDIA_PUBLISHER, language, "catalogue listing",
                                        "catalogue_only", code=catalogue_code, attributions=attributions)
            if attributions:
                edition["kind"] = "commentary_edition"
            if detail:
                edition["source_urls"].append(detail)
            yield work, edition, [], []
        return
    raise ValueError("Swami Sivananda sales catalogue section is missing")


# The shop exposes these products as zero-price PDFs but requires a checkout.
# This is a leads list; the products do not all give an individual author credit.
def sa_checkout_leads(markup, source_url=SA_FREE):
    for href, label in Markup(markup).links:
        url = urljoin(source_url, href)
        parts = urlsplit(url)
        if parts.netloc != urlsplit(source_url).netloc or not parts.path.startswith("/product/"):
            continue
        title, marker, _price = label.partition("(PDF)")
        if marker and not parts.query:
            yield {"title": clean(title), "source_url": url, "author": None,
                   "publisher": SA_PUBLISHER, "availability": "free_checkout"}


GERMAN_TITLES = {
    "autobiographie": ("Autobiography of Swami Sivananda", "Autobiographie von Swami Sivananda"),
    "die-kraft-der-gedanken": ("Thought Power", "Die Kraft der Gedanken"),
    "die-wissenschaft-des-pranayamas": ("The Science of Pranayama", "Die Wissenschaft des Pranayamas"),
    "feste-und-fasten": ("Hindu Fasts & Festivals", "Feste und Fastentage im Hinduismus"),
    "goetter-und-goettinnen": ("Hindu Gods and Goddesses", "Götter und Göttinnen im Hinduismus"),
    "goettliche-erkenntnis": ("Bliss Divine", "Göttliche Erkenntnis"),
    "goettliches-elixier": ("Elixir Divine", "Göttliches Elixier"),
    "inspirierende-geschichten": ("Inspiring Stories", "Inspirierende Geschichten"),
    "japa-yoga": ("Japa Yoga", "Japa Yoga"),
    "konzentration-und-meditation": ("Concentration and Meditation", "Konzentration und Meditation"),
    "mind": ("Mind–Its Mysteries and Control", "Mind"),
    "parabeln": ("Parables of Sivananda", "Parabeln"),
    "sadhana": ("Sadhana (Hardbound)", "Sadhana"),
    "samadhi-yoga": ("Samadhi Yoga", "Samadhi Yoga"),
}


def german_editions(markup, source_url):
    links = {urldefrag(urljoin(source_url, href)).url for href, _label in Markup(markup).links}
    for slug, (original_title, title) in GERMAN_TITLES.items():
        url = GERMAN_INDEX + slug + "/"
        if url not in links:
            continue
        availability = "direct" if slug == "autobiographie" else "online_reading"
        work, edition = book_record(original_title, url, "Yoga Vidya Verlag", "German",
                                    "German translation", availability)
        edition.update(title=title, kind="translation")
        edition["source_urls"].append(source_url)
        files = []
        if slug == "autobiographie":
            files.append(file_record(edition, GERMAN_AUTOBIOGRAPHY, url, "pdf"))
            edition["rights"].update({
                "public_redistribution": "all_rights_reserved",
                "evidence_url": GERMAN_AUTOBIOGRAPHY + "#page=2",
            })
        yield work, edition, files, []


def festival_chapters(markup, source_url, work, edition):
    chapters = {}
    for href, label in Markup(markup).links:
        url = urldefrag(urljoin(source_url, href)).url
        if not url.startswith(FESTIVALS) or url == FESTIVALS:
            continue
        match = re.match(r'Kapitel\s+(\d+)\s*[–-]\s*["“]?(.*?)["”]?$', label)
        if match:
            number = int(match[1])
            title = {"Ganesh Chaturthi": "Ganesha Chaturthi",
                     "Durga Puja oder Navaratri": "Durga Puja Navaratri"}.get(match[2], match[2])
            chapters[number] = (url, title)
        elif label in {"Die Feste im Jahresablauf", "Vorwort des deutschen Herausgebers",
                       "Vorwort des indischen Herausgebers"}:
            chapters[{"Die Feste im Jahresablauf": -2, "Vorwort des deutschen Herausgebers": -1,
                      "Vorwort des indischen Herausgebers": 0}[label]] = (url, label)
    if not set(range(-2, 31)).issubset(chapters):
        raise ValueError("The German publisher's chapter list is incomplete")
    edition["availability"] = "direct"
    edition["rights"].update({
        "local_access": "publisher_offers_free_access",
        "translation_permission_notice_url": FESTIVALS_RIGHTS,
        "public_redistribution": "all_rights_reserved",
    })
    files = []
    for number, (url, title) in sorted(chapters.items()):
        part = file_record(edition, url, source_url, "html")
        part.update(component_title=title, component_order=number)
        files.append(part)
    return work, edition, files, []
