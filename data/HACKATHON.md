# Quarry MCP: hackathon setup

Quarry is a read-only database of construction products, their manufacturers, and their environmental documents such as EPDs. Once you connect it to Claude Code, you can ask questions about that data in plain language.

## What you need

- Claude Code installed and signed in. Check with `claude --version`.

## 1. Add the Quarry server

Run this in the folder you're working in:

```bash
claude mcp add --transport http -s local quarry https://quarry.ex.priot.si/mcp --header "Authorization: Bearer qk_6qw5Za7UQqNYl1yLbfkBLhXots117Mgp_Qr78jTfXbE"
```

`-s local` makes Quarry available only to you, in this folder. To use it in every folder, replace it with `-s user`.

## 2. Check the connection

```bash
claude mcp list
```

`quarry` should show as connected. You can also run `/mcp` inside a Claude Code session to check.

## 3. Try it

Start `claude` in the same folder and ask something like:

- "List the product categories in Quarry."
- "Find insulation products from manufacturers in Slovenia that have a valid EPD."
- "Find a manufacturer by name and show its products."
- "Find the EPD for product code X and summarize what it says."

## Available tools

| Tool | What it does |
| --- | --- |
| `search_products` | Search products by description or code. You can filter by category, company, country, document type, scheme, valid EPD, and properties. |
| `get_product` | Get one product by its ID. |
| `search_companies` | Search companies by name or domain, optionally by country. |
| `get_company` | Get one company by its ID. |
| `search_documents` | Search documents by title, registration number, or product code. |
| `get_document` | Get one document by its ID. |
| `list_reference` | List categories, document types, schemes, or property definitions. |

Country filters use uppercase two-letter codes such as `SI`, `DE`, or `IE`. Results come in pages, and Claude Code fetches the next page when it needs to.

## Troubleshooting

- **401 / unauthorized:** the header got cut off when you copied it. Remove the server and add it again with the full command.
- **Quarry doesn't show up in Claude:** with `-s local` it only works in the folder where you ran `claude mcp add`. Either start `claude` in that folder or add the server again with `-s user`.
- **Remove it:** `claude mcp remove quarry -s local`

## Fallback: get EPDs straight from the source

If the MCP server doesn't work for you, you can download the same data from the public registries Quarry collects from.

### Registries Quarry uses

| Registry | Region | Browse | API base |
| --- | --- | --- | --- |
| ÖKOBAUDAT | Germany | https://www.oekobaudat.de/en.html | `https://oekobaudat.de/OEKOBAU.DAT/resource` |
| Kiwa EPD | Europe | https://kiwa.lca-data.com/ | `https://kiwa.lca-data.com/resource` |
| EPDItaly | Italy | https://epditaly.lca-data.com/ | `https://epditaly.lca-data.com/resource` |
| AENOR GlobalEPD | Spain | https://globalepd.lca-data.com/ | `https://globalepd.lca-data.com/resource` |
| ITB EPD | Poland | https://itb.lca-data.com/ | `https://itb.lca-data.com/resource` |
| EPD Ireland | Ireland | https://epdireland.lca-data.com/ | `https://epdireland.lca-data.com/resource` |
| RTS EPD | Finland | https://rts.lca-data.com/ | `https://rts.lca-data.com/resource` |
| ZAG certificates and approvals | Slovenia | https://www.zag.si/certifikati-in-soglasja/ | none, web pages and PDFs only |

All of these except ZAG run soda4LCA, so the same API calls work on every one. Replace `<base>` with an API base from the table.

Search by name:

```bash
curl "<base>/processes?format=json&search=true&name=concrete&pageSize=20"
```

The response has a `data` list. Each entry has a `uuid` you can use to download the full dataset:

```bash
curl "<base>/processes/<uuid>?format=json"
```

```bash
curl -o epd.zip "<base>/processes/<uuid>/zipexport"
```

Use `format=xml` instead of `format=json` for the original ILCD+EPD XML. Use `startIndex` with `pageSize` to page through results. To open a dataset in the browser, go to `<site>/datasetdetail/process.xhtml?uuid=<uuid>`, where `<site>` is the API base without `/resource`.

### Other major registries (browse by hand only)

Quarry doesn't collect from these. You can browse them and download individual EPDs by hand, but check each site's terms before scraping or reusing their data in bulk.

| Registry | Link |
| --- | --- |
| International EPD System (Environdec) | https://www.environdec.com/library |
| EPD-Norge | https://www.epd-norge.no/ |
| IBU (Institut Bauen und Umwelt) | https://ibu-epd.com/ |
| EPD Hub | https://www.epdhub.com/ |
| ECO Platform portal | https://data.eco-platform.org/ |
| EC3 (Building Transparency) | https://buildingtransparency.org/ |

## Please note

- Access is read-only, so you can't change anything in Quarry.
- The key is shared with the hackathon group only. Don't post it publicly or commit it to a public repo.
