# Input formats (observed, not assumed)

Generated from the real files in `data/hackathon/` on 2026-11-13. Dumps: `npx tsx scripts/inspect-boq.ts <file.xlsx>`.

## Bills of quantities (`popis_Stavba_M_*.xlsx`)

All three files have the **same layout**: two sheets, `Elementi` (data) and `Materiali` (material list).

| File | Elementi rows (excl. header) | Materiali rows | Distinct GlobalIds |
|---|---|---|---|
| popis_Stavba_M_A_beton.xlsx | 126 | 15 + "Skupaj" | 44 |
| popis_Stavba_M_B_opeka.xlsx | 114 | 15 + "Skupaj" | 44 |
| popis_Stavba_M_C_les.xlsx | 116 | 16 + "Skupaj" | 44 |

### Sheet `Elementi` — header row (row 1, identical in all files)

`GlobalId | IfcClass | Oznaka | Ime | Etaza | Sloj | Material | Kategorija | Debelina_m | Povrsina_m2 | Prostornina_m3 | Gostota_kg_m3 | Masa_kg`

| Column | Meaning | Observed |
|---|---|---|
| GlobalId | IFC GlobalId of the element | Every GlobalId exists in the matching IFC (44/44 per variant) |
| IfcClass | IFC entity | IfcDoor, IfcFooting, IfcSlab, IfcWall, IfcWindow |
| Oznaka | element tag (e.g. `SZ1-J`) | = IFC `Tag` |
| Ime | element name (`Zunanja stena`, …) | = IFC `Name` |
| Etaza | storey | TM-Temelji, PR-Pritličje, NS-Nadstropje, ST-Streha |
| Sloj | layer index `1..5`, or `A` for reinforcement | |
| Material | material name (Slovenian) | = IFC material names; rebar `Armaturno jeklo B500B` is **only** in the BOQ |
| Kategorija | coarse category (english) | concrete, steel, insulation, screed, bitumen, gravel, plaster, gypsum, plastic, glass, wood, brick |
| Debelina_m | layer thickness, m | null for footings, rebar, windows, doors |
| Povrsina_m2 | layer area, m² | windows/doors: only area, no volume |
| Prostornina_m3 | layer volume, m³ | null for windows and doors |
| Gostota_kg_m3 | density used by the designer | always present |
| Masa_kg | mass = volume × density | null when volume is null |

**There is one row per element *layer*** (not a classic priced BOQ with codes/sections). There are no section headers, subtotals or empty rows in these files; no unit column (units are encoded in the header names); no prices.

### Sheet `Materiali`

Header: `Material | Kategorija | Prostornina_m3 | Masa_kg | Povrsina_m2 (okna, vrata)` — the three quantity columns are **empty** (formula cells without cached values), last row is `Skupaj`. The parser ignores this sheet.

### Sample rows: header + first 10 data rows of `Elementi` per file

#### A_beton
```
--- sheet Elementi rows=127 ref=A1:M127
0 ["GlobalId","IfcClass","Oznaka","Ime","Etaza","Sloj","Material","Kategorija","Debelina_m","Povrsina_m2","Prostornina_m3","Gostota_kg_m3","Masa_kg"]
1 ["3Rhhq$bOzNx9tMm_h30O4v","IfcDoor","V0-vhod","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,2.42,null,500,null]
2 ["3wqaTmeifLBxelHVD8f68g","IfcDoor","V1-N1","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,1.89,null,500,null]
3 ["0hCTiocc5K1QUOWE762YPU","IfcDoor","V1-N2","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,1.89,null,500,null]
4 ["0fVv9umWPQYgCxklvAbExG","IfcDoor","V2-N1","Vrata","NS-Nadstropje","1","Les (vrata)","wood",null,1.89,null,500,null]
5 ["1a_9VXE9jLgPmfXfVkAwfj","IfcDoor","V2-N2","Vrata","NS-Nadstropje","1","Les (vrata)","wood",null,1.89,null,500,null]
6 ["131z0LnsDKIh2P8ctdQmL7","IfcFooting","T-J","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,9.632,2400,23116.8]
7 ["131z0LnsDKIh2P8ctdQmL7","IfcFooting","T-J","Pasovni temelj","TM-Temelji","A","Armaturno jeklo B500B","steel",null,null,0.06135,7850,481.6]
8 ["1wQkCnzRrJ3gZ_DD6VcJwH","IfcFooting","T-N1","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,4.704,2400,11289.6]
9 ["1wQkCnzRrJ3gZ_DD6VcJwH","IfcFooting","T-N1","Pasovni temelj","TM-Temelji","A","Armaturno jeklo B500B","steel",null,null,0.02996,7850,235.2]
10 ["2CfNgA5R1ThQ9E$Zn99s2E","IfcFooting","T-N2","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,4.704,2400,11289.6]
```
#### B_opeka
```
--- sheet Elementi rows=115 ref=A1:M115
0 ["GlobalId","IfcClass","Oznaka","Ime","Etaza","Sloj","Material","Kategorija","Debelina_m","Povrsina_m2","Prostornina_m3","Gostota_kg_m3","Masa_kg"]
1 ["1o5cYkPMrPpQoRhzn0MHEd","IfcDoor","V0-vhod","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,2.42,null,500,null]
2 ["1gq01bqKzVhOjVlL1TOBbe","IfcDoor","V1-N1","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,1.89,null,500,null]
3 ["2M6HqKdwzO0QEu65rKvBfV","IfcDoor","V1-N2","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,1.89,null,500,null]
4 ["2ClTJ_W4fIeAZwg6oqKA_d","IfcDoor","V2-N1","Vrata","NS-Nadstropje","1","Les (vrata)","wood",null,1.89,null,500,null]
5 ["2tFo2WucvUcQ2fswvzi5pA","IfcDoor","V2-N2","Vrata","NS-Nadstropje","1","Les (vrata)","wood",null,1.89,null,500,null]
6 ["1G6Vs8G3TMpf8SYuil5dcC","IfcFooting","T-J","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,9.632,2400,23116.8]
7 ["1G6Vs8G3TMpf8SYuil5dcC","IfcFooting","T-J","Pasovni temelj","TM-Temelji","A","Armaturno jeklo B500B","steel",null,null,0.06135,7850,481.6]
8 ["2kiLXLUDbGN8F9pC6mmIFw","IfcFooting","T-N1","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,4.704,2400,11289.6]
9 ["2kiLXLUDbGN8F9pC6mmIFw","IfcFooting","T-N1","Pasovni temelj","TM-Temelji","A","Armaturno jeklo B500B","steel",null,null,0.02996,7850,235.2]
10 ["1xnaGCIjbUPA0gK958mpXG","IfcFooting","T-N2","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,4.704,2400,11289.6]
```
#### C_les
```
--- sheet Elementi rows=117 ref=A1:M117
0 ["GlobalId","IfcClass","Oznaka","Ime","Etaza","Sloj","Material","Kategorija","Debelina_m","Povrsina_m2","Prostornina_m3","Gostota_kg_m3","Masa_kg"]
1 ["3EPoMR_ubQi8UkqkQNO0eQ","IfcDoor","V0-vhod","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,2.42,null,500,null]
2 ["33b$qdJPDI8hUgYnYTlhg1","IfcDoor","V1-N1","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,1.89,null,500,null]
3 ["14xhAyc6TRRPHOV4v4LDDk","IfcDoor","V1-N2","Vrata","PR-Pritličje","1","Les (vrata)","wood",null,1.89,null,500,null]
4 ["2uHA4mtKDNiPKFljCf4v8G","IfcDoor","V2-N1","Vrata","NS-Nadstropje","1","Les (vrata)","wood",null,1.89,null,500,null]
5 ["3EBU4AVpLJrhGWztpM0IJ$","IfcDoor","V2-N2","Vrata","NS-Nadstropje","1","Les (vrata)","wood",null,1.89,null,500,null]
6 ["0X__VgQL9QUOvG3NQSqKDg","IfcFooting","T-J","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,9.632,2400,23116.8]
7 ["0X__VgQL9QUOvG3NQSqKDg","IfcFooting","T-J","Pasovni temelj","TM-Temelji","A","Armaturno jeklo B500B","steel",null,null,0.06135,7850,481.6]
8 ["2AQ7itPWvH$O7xvms2A0MI","IfcFooting","T-N1","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,4.704,2400,11289.6]
9 ["2AQ7itPWvH$O7xvms2A0MI","IfcFooting","T-N1","Pasovni temelj","TM-Temelji","A","Armaturno jeklo B500B","steel",null,null,0.02996,7850,235.2]
10 ["016q8EkxPJAfVqeYhhfSHB","IfcFooting","T-N2","Pasovni temelj","TM-Temelji","1","Armirani beton C25/30","concrete",null,null,4.704,2400,11289.6]
```

Materials per variant (Material | Kategorija):

- **A beton:** Les (vrata), Armirani beton C25/30, Armaturno jeklo B500B, Kamena volna, Cementni estrih, Toplotna izolacija EPS, Bitumenska hidroizolacija, Prodec, Podložni beton C12/15, Toplotna izolacija XPS, Apneno-cementni omet, Mavčno-kartonska plošča, Silikatni zaključni omet, PVC okenski okvir, Troslojno izolacijsko steklo
- **B opeka:** as A without EPS, plus Opečni modularni blok (brick, 800 kg/m³); façade insulation is Kamena volna
- **C les:** Križno lepljen les (CLT), Lesena vlaknena izolacija, Mavčno-vlaknena plošča, Lesena fasadna obloga (macesen), Lesen okenski okvir (smreka) + shared items (foundation concrete + rebar, XPS, screed, bitumen, gravel, glass, doors, gypsum board, stone wool)

**GFA is not in any file.** Each floor slab is 160 m² (P-TEMELJNA, P-MED1); the roof slab is ~176–186 m². `projects.gfa_m2` stays null until a user enters it.

## IFC models (`Stavba_M_*.ifc`)

IFC4, `ReferenceView_V1.2`, exported with IfcOpenShell 0.9.0. Project `AI Hackathon 2026`. Units: metre, m², m³, kg.

| Entity | A beton | B opeka | C les |
|---|---|---|---|
| IfcWall | 14 | 14 | 14 |
| IfcSlab | 3 | 3 | 3 |
| IfcFooting | 6 | 6 | 6 |
| IfcWindow | 16 | 16 | 16 |
| IfcDoor | 5 | 5 | 5 |
| IfcColumn / IfcBeam / IfcRoof / IfcCovering | 0 | 0 | 0 |
| IfcOpeningElement | 21 | 21 | 21 |
| IfcBuildingStorey | 4 | 4 | 4 |
| IfcMaterial | 14 | 14 | 15 |
| IfcMaterialLayerSet (+Usage) | 6 | 6 | 6 |
| IfcMaterialConstituentSet | 1 (windows) | 1 | 1 |
| IfcRelAssociatesMaterial | 9 | 9 | 9 |
| IfcElementQuantity (`Qto_*BaseQuantities`) | 44 | 44 | 44 |
| IfcPropertySet | 38 | 26 | 24 |

- **Materials:** walls/slabs via `IfcMaterialLayerSetUsage → IfcMaterialLayerSet → IfcMaterialLayer → IfcMaterial`; windows via `IfcMaterialConstituentSet` (frame 25 %, glazing 75 %); doors and footings directly to `IfcMaterial`. Material `Category` holds the same english category as the BOQ.
- **Base quantities exist for every element:** `Qto_WallBaseQuantities` (NetVolume, NetSideArea, …), `Qto_SlabBaseQuantities` (NetVolume, NetArea), `Qto_FootingBaseQuantities` (NetVolume), `Qto_WindowBaseQuantities` / `Qto_DoorBaseQuantities` (Area).
- **Property sets:** `Pset_WallCommon`, `Pset_SlabCommon` (IsExternal, LoadBearing), `Pset_ConcreteElementGeneral` (StrengthClass, ReinforcementStrengthClass, ReinforcementVolumeRatio) in concrete elements; `Pset_MaterialCommon.MassDensity` on materials.
- **Reinforcement** is not modelled as IfcReinforcingBar; it exists only as BOQ rows (`Sloj = A`) and as `ReinforcementVolumeRatio`.
- Strings use STEP escapes (`Podlo\X2\017E\X0\ni beton`) — decoded by `decodeIfcString`.

## Consequences for the parsers

1. `lib/import/boq.ts` maps the header by name (known layout), with a Claude fallback for unknown layouts. One line item per `Elementi` row. Quantity = `Prostornina_m3` (unit m3) if present, else `Povrsina_m2` (m2), else `Masa_kg` (kg). Thickness = `Debelina_m`; density = `Gostota_kg_m3` (kept on the line item, used for unit conversion).
2. IFC ↔ line item linking uses the **GlobalId column** (exact). Material-name token overlap is only the fallback for BOQs without GlobalIds.
