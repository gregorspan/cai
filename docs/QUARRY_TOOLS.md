# Quarry MCP tools

Endpoint: `QUARRY_MCP_URL` (hackathon: `https://quarry.ex.priot.si/mcp`), Streamable HTTP, `Authorization: Bearer $QUARRY_MCP_TOKEN`. Server name `quarry`, protocol `2025-03-26`, read-only. Captured with `listTools` on 2026-11-13 (`scripts/quarry-probe.mts tools`).

Server instructions (verbatim): _Typical flow: search_products to find candidates, then get_product with the id for properties, linked documents and GWP. Use list_reference first whenever a filter needs a category, document type, scheme or property key. Ids are integers taken from earlier results; never guess them. Labels and descriptions are objects with sl and en text. Empty fields are omitted from answers. Values are transcribed from registries and documents and can be incomplete; name the document code when citing a figure._

## `search_products`

Find construction products by meaning, name or code, optionally narrowed by category, company, country, linked document type, scheme, valid EPD and technical properties. Use it to answer which products exist, or to get the id for get_product. Each item has id, name, code, company, family, variants, categories, description and has_valid_epd; properties and documents come from get_product. Country is an uppercase ISO alpha-2 code. A category filter includes the descendants of each selected category, but a product classified only to a broad category does not match the filters of its child categories. no_strong_match true means nothing was semantically close to q, so treat the items as weak guesses and consider rephrasing; it is absent without q. When next_cursor is present, pass it as cursor with the same query and filters for the next page.

```json
{
  "type": "object",
  "properties": {
    "limit": {
      "default": 20,
      "description": "Results per page.",
      "maximum": 100,
      "minimum": 1,
      "title": "Limit",
      "type": "integer"
    },
    "cursor": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "next_cursor of the previous page. Keep the query and filters unchanged.",
      "title": "Cursor"
    },
    "q": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "What to look for: product name, material, intended use, or a product or EPD code. Free text in any language; matched by meaning, by words and by exact code. Omit to list products by name.",
      "title": "Q"
    },
    "category": {
      "description": "Category ids from list_reference(kind=categories). A product matches when it is in any listed category or one of its descendants.",
      "items": {
        "type": "string"
      },
      "title": "Category",
      "type": "array"
    },
    "company": {
      "anyOf": [
        {
          "maximum": 9223372036854776000,
          "minimum": -9223372036854776000,
          "type": "integer"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Company id from search_companies.",
      "title": "Company"
    },
    "country": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Country of the company as an uppercase ISO alpha-2 code, such as SI.",
      "title": "Country"
    },
    "document_type": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Keep products with a linked document of this type id from list_reference(kind=document-types), such as epd or dop.",
      "title": "Document Type"
    },
    "scheme": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Keep products with a linked document under this scheme id from list_reference(kind=schemes), such as eu-ecolabel.",
      "title": "Scheme"
    },
    "epd": {
      "anyOf": [
        {
          "const": "valid",
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "valid keeps products with an EPD that has not expired.",
      "title": "Epd"
    },
    "property": {
      "description": "Filters on normalised properties; every filter must hold. Numeric: key:min..max in the unit of the property, either bound may be empty, such as thermal_conductivity:..0.035 or thickness:50..100. Class: key:value, such as reaction_to_fire:A1. Keys, units and classes come from list_reference(kind=properties). Products without the property never match.",
      "items": {
        "type": "string"
      },
      "title": "Property",
      "type": "array"
    },
    "include_mismatched": {
      "default": false,
      "description": "Also count document links that were judged not to belong to the product when applying document_type, scheme and epd.",
      "title": "Include Mismatched",
      "type": "boolean"
    }
  },
  "title": "productsArguments"
}
```

## `get_product`

Get one product by id from search_products. The answer is small by default: identity, company, categories, description, normalised technical properties with units, and linked documents with type, code, validity and declared_unit. A linked document with a carbon footprint carries climate: GWP-total per life cycle module (A1-A3 production, A4-A5 construction, B use, C end of life, D beyond the system) for this product, as printed and per document.declared_unit; modules are not summed, and registry and document values are separate tables. link_kind says how the document relates to the product (exact, average, reference_product, component, page_listed, unclear) and link_status whether that was confirmed. Ask for more only when needed: indicator and module for specific indicators, include for whole sections. other_scopes names other products covered by the same documents.

```json
{
  "type": "object",
  "properties": {
    "product_id": {
      "description": "Id from search_products.",
      "maximum": 9223372036854776000,
      "minimum": -9223372036854776000,
      "title": "Product Id",
      "type": "integer"
    },
    "include_mismatched": {
      "default": false,
      "description": "Also return document links with link_status mismatch, which were judged not to belong to this product.",
      "title": "Include Mismatched",
      "type": "boolean"
    },
    "scope": {
      "default": "product",
      "description": "One document often covers several products. product returns indicators and raw properties that apply to this product or to the whole document. all also returns those of the other products, named in other_scopes.",
      "enum": [
        "product",
        "all"
      ],
      "title": "Scope",
      "type": "string"
    },
    "include": {
      "anyOf": [
        {
          "items": {
            "enum": [
              "indicators",
              "raw_properties",
              "evidence"
            ],
            "type": "string"
          },
          "type": "array"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Extra sections, omitted by default to keep the answer small. indicators: every environmental indicator of the linked EPDs per life cycle module. raw_properties: printed technical properties that have no normalised key. evidence: where each value comes from, as indexes into a top-level evidence table of sources, file hashes and reader versions.",
      "title": "Include"
    },
    "indicator": {
      "anyOf": [
        {
          "items": {
            "type": "string"
          },
          "type": "array"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Indicator keys to return, case-insensitive, such as GWP-total, GWP-fossil, PERE or PENRT. Giving any returns indicators without include.",
      "title": "Indicator"
    },
    "module": {
      "anyOf": [
        {
          "items": {
            "type": "string"
          },
          "type": "array"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Life cycle modules to return, case-insensitive, such as A1-A3, A4, C3, C4 or D. Scenario variants of a module are kept. Giving any returns indicators without include.",
      "title": "Module"
    }
  },
  "required": [
    "product_id"
  ],
  "title": "productArguments"
}
```

## `search_companies`

Find manufacturers and other companies by name or web domain, optionally by country as an uppercase ISO alpha-2 code, such as IE. Use it to get a company id for the company filter of search_products and search_documents. Each item has id, name, domain and country. When next_cursor is present, pass it as cursor with the same query and filters for the next page.

```json
{
  "type": "object",
  "properties": {
    "limit": {
      "default": 20,
      "description": "Results per page.",
      "maximum": 100,
      "minimum": 1,
      "title": "Limit",
      "type": "integer"
    },
    "cursor": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "next_cursor of the previous page. Keep the query and filters unchanged.",
      "title": "Cursor"
    },
    "q": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Company name, tolerant of typos, or its web domain or URL. Omit to list companies by name.",
      "title": "Q"
    },
    "country": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Uppercase ISO alpha-2 country code, such as SI.",
      "title": "Country"
    }
  },
  "title": "companiesArguments"
}
```

## `get_company`

Get one company by id from search_companies: name, domain, country and how many products and documents it has. To list them, use search_products or search_documents with the company filter.

```json
{
  "type": "object",
  "properties": {
    "company_id": {
      "description": "Id from search_companies.",
      "maximum": 9223372036854776000,
      "minimum": -9223372036854776000,
      "title": "Company Id",
      "type": "integer"
    }
  },
  "required": [
    "company_id"
  ],
  "title": "companyArguments"
}
```

## `search_documents`

Find documents such as EPDs, declarations of performance, certificates and technical sheets by title, registration number or the code of a linked product, optionally narrowed by type, company, scheme, validity and presence. Use it to check whether a document exists and is valid, or to get the id for get_document. Each item has id, type, code, title, company, valid_until, validity and presence. Use presence=all to include active and withdrawn documents. When next_cursor is present, pass it as cursor with the same query and filters for the next page.

```json
{
  "type": "object",
  "properties": {
    "limit": {
      "default": 20,
      "description": "Results per page.",
      "maximum": 100,
      "minimum": 1,
      "title": "Limit",
      "type": "integer"
    },
    "cursor": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "next_cursor of the previous page. Keep the query and filters unchanged.",
      "title": "Cursor"
    },
    "q": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Document title, registration number such as an EPD number, or the code of a linked product. Omit to list documents.",
      "title": "Q"
    },
    "type": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Document type id from list_reference(kind=document-types), such as epd or dop.",
      "title": "Type"
    },
    "company": {
      "anyOf": [
        {
          "maximum": 9223372036854776000,
          "minimum": -9223372036854776000,
          "type": "integer"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Company id from search_companies.",
      "title": "Company"
    },
    "scheme": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "Scheme id from list_reference(kind=schemes), such as eu-ecolabel.",
      "title": "Scheme"
    },
    "validity": {
      "anyOf": [
        {
          "$ref": "#/$defs/Validity"
        },
        {
          "type": "null"
        }
      ],
      "default": null,
      "description": "valid: not yet expired. expired: past valid_until. unknown: no expiry date known."
    },
    "presence": {
      "anyOf": [
        {
          "$ref": "#/$defs/Presence"
        },
        {
          "const": "all",
          "type": "string"
        },
        {
          "type": "null"
        }
      ],
      "default": "active",
      "description": "active: still listed at its source. withdrawn: no longer listed. Use all to include active and withdrawn documents.",
      "title": "Presence"
    }
  },
  "$defs": {
    "Presence": {
      "enum": [
        "active",
        "withdrawn"
      ],
      "title": "Presence",
      "type": "string"
    },
    "Validity": {
      "enum": [
        "valid",
        "expired",
        "unknown"
      ],
      "title": "Validity",
      "type": "string"
    }
  },
  "title": "documentsArguments"
}
```

## `get_document`

Get one document by id from search_documents or from the documents of get_product: type, code, title, owner, operator, validity, declared_unit, schemes, every linked product, every indicator value and printed property with its evidence, and file_url, a temporary link to the stored file. The answer for an EPD can be very large. For the figures of one product prefer get_product with indicator and module.

```json
{
  "type": "object",
  "properties": {
    "document_id": {
      "description": "Id from search_documents or get_product.",
      "maximum": 9223372036854776000,
      "minimum": -9223372036854776000,
      "title": "Document Id",
      "type": "integer"
    }
  },
  "required": [
    "document_id"
  ],
  "title": "documentArguments"
}
```

## `list_reference`

List the fixed vocabularies behind filters and ids. categories: the product category tree with id, parent_id, level and assignable. document-types: ids such as epd and dop. schemes: label and certification schemes such as eu-ecolabel. properties: normalised property keys with unit, value_type and allowed classes, for the property filter of search_products. Labels are in sl and en. The categories list is long; the others are short.

```json
{
  "type": "object",
  "properties": {
    "kind": {
      "description": "Which vocabulary to list.",
      "enum": [
        "categories",
        "document-types",
        "schemes",
        "properties"
      ],
      "title": "Kind",
      "type": "string"
    }
  },
  "required": [
    "kind"
  ],
  "title": "referenceArguments"
}
```

## Observed response shapes (from `data/fixtures/quarry/`)

All tools return a single `content[0].text` JSON string (no `structuredContent`).

- **search_products** → `{ items: [{ id, name, code?, company{id,name,country}, family?, is_family, variants[], categories[{id,label{sl,en}}], description{sl,en}, has_valid_epd, score, sources[{source_id,url,licence,presence,...}] }], next_cursor, no_strong_match }`. No declared unit, density or GWP — those need `get_product`.
- **get_product** → product fields + `properties[{key,unit,min,max,raw_value,raw_unit,document_id,...}]` + `documents[{ document{ id, type{id}, code, title, company, owner_text, valid_from, valid_until, validity, presence, declared_unit{amount,unit,unit_text,raw_amount,parse_error} }, link_kind, link_status, climate[{ applies_to, origin: "document"|"registry", rows[{ key:"GWP-total", unit, values{ "A1-A3": n, A1, A2, A3, A4, A5, C1..C4, D, or scenario keys like "C4:INC", "D:REC" }, disagrees[], parse_errors[] }] }] }]` + `other_scopes[]`.

- **get_product** documents also carry `document.company{id,name,country}`; country is an uppercase ISO alpha-2 code.
- **search_companies** → `{ items: [{ id, name, country, sources[] }], next_cursor }` (`search_companies_si.json`).
- **get_company** → `{ id, name, domain?, country, sources[], document_count, product_count }` (`get_company_27.json`, `get_company_1116.json`; `domain` is absent for 1116).

Observed quirks the normalizer handles:

1. `A1-A3` is sometimes missing while `A1`, `A2`, `A3` are present (product 6421) → summed in code.
2. Scenario variants (`C3:REC`, `C4:INC`, `D:LAND` …, product 298) instead of a plain module.
3. Declared unit amounts other than 1 (`1000 kg`, product 6421; `1 t`, product 1327).
4. Density property can be mis-transcribed (`2,237 kg/m3` for concrete, product 2432) → plausibility check.
5. `disagrees` lists modules where registry and document values differ → data-quality flag.
6. Same EPD can be `origin: "registry"` only (product 6421) or `"document"` (2432, 1327, 298).
