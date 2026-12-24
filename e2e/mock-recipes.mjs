// Mock pieces for "our own recipes" (migration 0008) and the AI recipe
// helper, used by e2e/mock-supabase.mjs:
//  - cocktails writes: tasters may add/edit/delete only source='ours' rows,
//    added_by must be them on insert, name and slug are unique -- mirroring
//    the DB's RLS policies and constraints;
//  - a stand-in for OpenRouter's chat completions (OPENROUTER_BASE_URL
//    points here in e2e) with canned structured answers;
//  - a recipe web page (with schema.org JSON-LD) for the link import.

export function createRecipeMocks({ cocktails, tastings, tasters, accounts, bearerEmail, readBody, sendJson, project }) {
  function uniqueViolation(res, column) {
    sendJson(res, 409, { code: "23505", message: `duplicate key value violates unique constraint "cocktails_${column}_key"` });
  }

  function eqFilter(url) {
    const f = [];
    for (const [key, value] of url.searchParams) if (value.startsWith("eq.")) f.push([key, value.slice(3)]);
    return (r) => f.every(([k, v]) => String(r[k]) === v);
  }

  function handleCocktailWrite(req, res, url) {
    const email = bearerEmail(req);
    const taster = email ? accounts.get(email) : null;
    const select = url.searchParams.get("select");
    if (req.method === "POST") {
      readBody(req).then((body) => {
        const row = [body].flat()[0];
        if (!taster || row.source !== "ours" || row.added_by !== taster) {
          sendJson(res, 403, { code: "42501", message: 'new row violates row-level security policy for table "cocktails"' });
          return;
        }
        if (cocktails.some((c) => c.name === row.name)) return uniqueViolation(res, "name");
        if (cocktails.some((c) => c.slug === row.slug)) return uniqueViolation(res, "slug");
        cocktails.push({
          id: `ours-${Date.now()}-${cocktails.length}`,
          diffords_rank: null,
          diffords_guide_id: null,
          diffords_guide_url: null,
          primary_spirits: [],
          glass: null,
          garnish: null,
          method_summary: null,
          ingredients: [],
          source_url: null,
          source_note: null,
          is_guess: false,
          is_original: false,
          ...row,
        });
        res.writeHead(201);
        res.end();
      });
      return;
    }
    // RLS: rows that aren't ours (or anything, for non-tasters) just don't
    // match, nor does an original from another household (only the adding
    // household edits a recipe, migration 0017).
    const householdOf = (id) => tasters.find((t) => t.id === id)?.household_id;
    const mayEdit = (c) => !c.is_original || (!!c.added_by && householdOf(c.added_by) === householdOf(taster));
    const matches = cocktails.filter((c) => taster && c.source === "ours" && eqFilter(url)(c) && (req.method !== "PATCH" || mayEdit(c)));
    if (req.method === "PATCH") {
      readBody(req).then((patch) => {
        if (patch.name && cocktails.some((c) => c.name === patch.name && !matches.includes(c))) {
          return uniqueViolation(res, "name");
        }
        // Marking someone else's recipe as an original fails the policy's check.
        if (patch.is_original === true && matches.some((c) => !mayEdit({ ...c, is_original: true }))) {
          sendJson(res, 403, { code: "42501", message: 'new row violates row-level security policy for table "cocktails"' });
          return;
        }
        const allowed = ["name", "primary_spirits", "glass", "garnish", "method_summary", "ingredients", "source_url", "source_note", "is_guess", "is_original"];
        for (const c of matches) for (const k of allowed) if (k in patch) c[k] = patch[k];
        sendJson(res, 200, matches.map((c) => project(c, select)));
      });
      return;
    }
    if (req.method === "DELETE") {
      // Only the taster who added it may delete it.
      for (const c of matches.filter((m) => m.added_by === taster)) {
        cocktails.splice(cocktails.indexOf(c), 1);
        for (let i = tastings.length - 1; i >= 0; i--) if (tastings[i].cocktail_id === c.id) tastings.splice(i, 1);
      }
      sendJson(res, 200, matches.filter((m) => m.added_by === taster).map((c) => project(c, select)));
      return;
    }
    sendJson(res, 405, { message: "mock-supabase: unsupported cocktails method" });
  }

  let lastOpenRouter = null;
  function handleOpenRouter(req, res) {
    if (req.headers.authorization !== "Bearer e2e-openrouter-key") {
      sendJson(res, 401, { error: { message: "bad key" } });
      return;
    }
    readBody(req).then((body) => {
      lastOpenRouter = body;
      const parts = body.messages?.[1]?.content ?? [];
      const text = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n");
      const hasImage = parts.some((p) => p.type === "image_url" && /^data:image\/jpeg;base64,/.test(p.image_url?.url ?? ""));
      let answer;
      const task = body.response_format?.json_schema?.name;
      let annotations;
      if (task === "menu_recipe") {
        if (/NOT A DRINK/.test(text)) {
          answer = { found: false, name: "", primarySpirits: [], glass: "", garnish: "", method: "", ingredients: [], sourceNote: "", warnings: [], reasoning: "", basedOn: [] };
        } else {
          answer = {
            found: true,
            name: "Menu Mystery",
            primarySpirits: ["Jamaican rum"],
            glass: "Double old fashioned",
            garnish: "Lime wheel",
            method: "Shake with ice and strain over crushed ice.",
            ingredients: [
              { amount: "1 1/2", unit: "fl oz", ingredient: "Aged Jamaican rum", catalogId: "aged-jamaican-rum" },
              { amount: "3/4", unit: "fl oz", ingredient: "Fresh lime juice", catalogId: "lime" },
              { amount: "1/2", unit: "fl oz", ingredient: "Honey syrup", catalogId: "" },
            ],
            sourceNote: "should be replaced",
            warnings: ["Honey syrup wasn't on the menu as a syrup; 1:1 assumed."],
            reasoning: "A classic sour structure, like our Daiquiri-style drinks.",
            basedOn: ["Painkiller", "Not One Of Ours"],
          };
        }
        if (Array.isArray(body.plugins) && body.plugins.some((p) => p.id === "web")) {
          annotations = [
            { type: "url_citation", url_citation: { url: "https://example.com/menu-mystery", title: "Menu Mystery at the bar" } },
            { type: "url_citation", url_citation: { url: "javascript:alert(1)", title: "bad" } },
          ];
        }
      } else if (task === "rum_number") {
        // A label the book doesn't list -> the checker's own classification; a listed one -> the book must win.
        const listed = /SMITH LABEL/.test(text);
        answer = {
          found: !/NOT A RUM/.test(text),
          product: listed ? "Smith & Cross Traditional Jamaica Rum" : "Mystery Estate 6 Year",
          origin: listed ? "Jamaica" : "Barbados",
          rawMaterial: "molasses",
          still: listed ? "pot" : "blend of pot and column",
          age: listed ? "" : "6 years",
          abv: listed ? 57 : 43,
          flavored: false,
          category: listed ? "blended-aged" : "blended-aged",
          confidence: "medium",
          reasoning: "A blend of pot and column rums aged six years.",
          warnings: [],
        };
      } else if (task === "recipe_critique") {
        // Negroni: "too bitter" -> less Campari, a dash of orange bitters; a trial of that -> a touch more.
        const campari = /- 20 ml Bitter Campari/.test(text) ? "25" : "20";
        const same = /NO CHANGE/.test(text);
        answer = {
          assessment: same ? "It sounds about right." : "Equal parts Campari carries a lot of bitterness; pulling it back lets the vermouth's sweetness balance it.",
          ingredients: [
            { amount: "30", unit: "ml", ingredient: "Gin", catalogId: "" },
            { amount: same ? "30" : campari, unit: "ml", ingredient: "Bitter Campari", catalogId: "" },
            { amount: "30", unit: "ml", ingredient: "Sweet Red Vermouth", catalogId: "" },
            ...(same ? [] : [{ amount: "1", unit: "dash", ingredient: "Orange bitters", catalogId: "orange-bitters" }]),
          ],
          reasons: same
            ? []
            : [
                { ingredient: "Bitter Campari", why: "Less of the bitter element." },
                { ingredient: "Orange bitters", why: "Keeps it bright with less Campari." },
              ],
          methodChange: same ? "" : "Stir a little longer for more dilution.",
          warnings: [],
        };
      } else if (task === "bottle") {
        answer = {
          found: true,
          product: "Pusser's Gunpowder Proof",
          catalogId: "navy-rum",
          sizeMl: 700,
          fillPercent: 62,
          warnings: ["Dark glass, so the level is a rough guess."],
        };
      } else if (task === "bottle_name") {
        answer = /NOT A BOTTLE/.test(text)
          ? { found: false, product: "", catalogId: "", sizeMl: 0, warnings: [] }
          : /Plantation/.test(text)
            ? { found: true, product: "Planteray O.F.T.D. Overproof Rum", catalogId: "overproof-aged-pot-rum", sizeMl: 700, warnings: [] }
            : { found: true, product: "Doorly's 12 Year Old Rum", catalogId: "aged-caribbean-rum", sizeMl: 750, warnings: ["Doorly's also makes a 5 and 8 year; 12 year assumed."] };
      } else if (task === "receipt") {
        answer = {
          found: true,
          store: "WineXpress",
          items: [
            { line: "PUSSERS GUNPWDR 700ML", product: "Pusser's Gunpowder Proof", catalogId: "navy-rum", sizeMl: 700, quantity: 1 },
            { line: "FALERNUM JDT 750", product: "John D. Taylor's Velvet Falernum", catalogId: "falernum", sizeMl: 750, quantity: 1 },
            { line: "COCO LOPEZ 15OZ", product: "Coco López", catalogId: "cream-of-coconut", sizeMl: 0, quantity: 2 },
            { line: "LIMES 6CT", product: "Limes", catalogId: "lime", sizeMl: 0, quantity: 1 },
            { line: "BAG FEE", product: "Bag fee", catalogId: "", sizeMl: 0, quantity: 1 },
          ],
          warnings: [],
        };
      } else if (/NO RECIPE HERE/.test(text)) {
        answer = { found: false, name: "", primarySpirits: [], glass: "", garnish: "", method: "", ingredients: [], sourceNote: "", warnings: [] };
      } else {
        const forTwo = /SERVES TWO/.test(text);
        const name = forTwo ? "Double Swizzle" : hasImage ? "Photo Punch" : /Link Swizzle/.test(text) ? "Link Swizzle" : "Test Swizzle";
        answer = {
          found: true,
          name,
          primarySpirits: ["Navy rum"],
          glass: "Tiki mug",
          garnish: "Mint sprig",
          method: "Shake with ice and strain over crushed ice.",
          servings: forTwo ? 2 : 1,
          ingredients: [
            { amount: "2", unit: "fl oz", ingredient: "Navy rum", catalogId: "navy-rum" },
            { amount: "1", unit: "fl oz", ingredient: "Pineapple juice", catalogId: "pineapple-juice" },
            { amount: "3/4", unit: "fl oz", ingredient: "Fresh lime juice", catalogId: "lime" },
            { amount: "1", unit: "dash", ingredient: "House tincture", catalogId: "not-a-real-id" },
          ],
          sourceNote: hasImage ? "Test book, p. 12" : "",
          warnings: hasImage ? ["The garnish was hard to read."] : [],
        };
      }
      sendJson(res, 200, { choices: [{ message: { role: "assistant", content: JSON.stringify(answer), ...(annotations ? { annotations } : {}) } }] });
    });
  }

  const RECIPE_PAGE = `<!doctype html><html><head><title>Link Swizzle</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Recipe","name":"Link Swizzle","recipeYield":"1 cocktail","recipeIngredient":["2 oz navy rum","1 oz pineapple juice"]}</script>
<script>var tracking = 1;</script></head><body><nav>Menu</nav><h1>Link Swizzle</h1><p>Shake &amp; strain.</p></body></html>`;

  /** Returns true if it handled the request. */
  return function handle(req, res, url, tableName) {
    if (req.method === "POST" && url.pathname === "/__mock/reset-recipes") {
      for (let i = cocktails.length - 1; i >= 0; i--) if (cocktails[i].source === "ours") cocktails.splice(i, 1);
      res.writeHead(204);
      res.end();
      return true;
    }
    if (req.method === "POST" && url.pathname === "/__openrouter/chat/completions") {
      handleOpenRouter(req, res);
      return true;
    }
    if (req.method === "GET" && url.pathname === "/__mock/last-openrouter") {
      sendJson(res, 200, lastOpenRouter);
      return true;
    }
    if (req.method === "GET" && url.pathname === "/__mock/recipe-page") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(RECIPE_PAGE);
      return true;
    }
    if (req.method === "GET" && url.pathname === "/__mock/redirect-to-page") {
      res.writeHead(302, { location: "/__mock/recipe-page" });
      res.end();
      return true;
    }
    if (tableName === "cocktails" && req.method !== "GET") {
      handleCocktailWrite(req, res, url);
      return true;
    }
    return false;
  };
}
