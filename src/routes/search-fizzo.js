// Fizzo novel metadata (search/trending/detail info only) — adapted for Nexus API
const BASE_URL = "https://api.tmtreader.com";
class FizzoClient {
  constructor({ lang = "id", region = "ID" } = {}) {
    this.lang = lang;
    this.region = region;
    this.headers = { "User-Agent": "Worldance/5.5.6" };
    this.commonParams = {
      aid: "4171",
      version_code: "55616",
      version_name: "5.5.6",
      app_name: "fizzo",
      device_platform: "android",
      os_api: "33",
      device_id: "7312345678901234567",
      iid: "7312345678901234567",
      language: lang,
      app_language: lang,
      ui_language: lang,
      sys_language: lang,
      user_language: lang,
      region,
      app_region: region,
      sys_region: region,
      current_region: region,
      carrier_region: region,
    };
  }

  async _get(path, params = {}) {
    const qs = new URLSearchParams({ ...this.commonParams, ...params });
    const res = await fetch(`${BASE_URL}${path}?${qs.toString()}`, {
      headers: this.headers, signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  static _cleanBook(b = {}) {
    let categories = [];
    if (typeof b.category_info === "string" && b.category_info.startsWith("[")) {
      try {
        categories = JSON.parse(b.category_info)
          .map((c) => c.Name)
          .filter(Boolean);
      } catch {}
    }
    return {
      book_id: b.book_id,
      title: b.book_name,
      author: b.author,
      abstract: b.abstract,
      thumb_url: b.thumb_url,
      word_number: b.word_number,
      chapter_count: b.serial_count,
      read_count: b.read_count || b.reader_uv_history,
      status: b.show_creation_status,
      categories,
      first_chapter_item_id: b.first_chapter_item_id,
      last_chapter_item_id: b.last_chapter_item_id,
    };
  }

  async home(tabIndex = 0) {
    const res = await this._get("/i18n_novel/bookmall/tab/v1/");
    const tabs = res?.data?.book_tab_infos || [];
    if (tabIndex >= tabs.length) return { tabs: tabs.length, sections: [] };
    const tab = tabs[tabIndex];
    const sections = [];
    for (const cell of tab.cells || []) {
      const books = (cell.books || [])
        .filter((b) => b.book_id)
        .map((b) => FizzoClient._cleanBook(b));
      if (books.length) {
        sections.push({ title: cell.name || cell.english_name, books });
      }
    }
    return { tab_name: tab.name, tab_count: tabs.length, sections };
  }

  async trending() {
    const res = await this._get("/i18n_novel/search/front_page/v1/");
    const out = [];
    for (const item of res?.data || []) {
      const words = (item.hot_search_word || [])
        .map((w) => w.data)
        .filter(Boolean);
      if (words.length) {
        out.push({
          title: item.english_name || item.client_log_module_name,
          words,
        });
      }
    }
    return out;
  }

  async suggest(query) {
    const res = await this._get("/i18n_novel/search/suggest/v1/", { query });
    const data = res?.data || {};
    return {
      query,
      suggestions: (data.suggest_items || []).map(
        (s) => s.text || s.word || s.name || s
      ),
      books: (data.query_result || [])
        .filter((b) => b && typeof b === "object")
        .map((b) => FizzoClient._cleanBook(b)),
    };
  }

  async search(query, { offset = 0, count = 10 } = {}) {
    const res = await this._get("/i18n_novel/search/page/v1/", {
      query,
      offset: String(offset),
      count: String(count),
    });
    const data = res?.data || {};
    const books = [];
    for (const cell of data.search_data || []) {
      for (const b of cell.books || []) {
        if (b.book_id) books.push(FizzoClient._cleanBook(b));
      }
    }
    return {
      query,
      has_more: data.has_more,
      next_offset: data.next_offset,
      books,
    };
  }

  async detail(bookId) {
    const res = await this._get("/i18n_novel/book/directory/info/v1/", {
      book_id: bookId,
      need_item_info: "true",
    });
    const data = res?.data || {};
    const book = FizzoClient._cleanBook(data.book_info || {});
    const ids = data.item_list || [];
    const titles = data.title_list || [];
    const words = data.chapter_word_number || [];
    const times = data.chapter_update_time || [];
    const chapters = ids.map((item_id, i) => ({
      index: i + 1,
      item_id,
      title: titles[i] ?? null,
      word_number: words[i] ?? null,
      update_time: times[i] ?? null,
    }));
    return { book, total_chapters: chapters.length, chapters };
  }
}
const fail=(res,msg)=>res.status(502).json({status:false,creator:"Nexus API",message:msg});
const bad=(res,msg)=>res.status(400).json({status:false,creator:"Nexus API",message:msg});

const client = new FizzoClient();
module.exports = function (app) {
  app.get("/search/fizzo", async (req, res) => {
    const q = String(req.query.q || "").trim();
    if (!q) return bad(res, "Parameter 'q' wajib diisi, contoh: ?q=cinta");
    try {
      const result = await client.search(q, { count: Math.min(Number(req.query.limit) || 10, 30) });
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal mencari novel Fizzo: " + e.message); }
  });
  app.get("/random/fizzo-trending", async (req, res) => {
    try {
      const result = await client.trending();
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal mengambil trending Fizzo: " + e.message); }
  });
  app.get("/search/fizzo-detail", async (req, res) => {
    const id = String(req.query.id || "").trim();
    if (!id) return bad(res, "Parameter 'id' (book_id) wajib diisi");
    try {
      const d = await client.detail(id);
      return res.json({ status: true, creator: "Nexus API", result: { book: d.book, total_chapters: d.total_chapters } });
    } catch (e) { return fail(res, "Gagal mengambil detail novel: " + e.message); }
  });
};
