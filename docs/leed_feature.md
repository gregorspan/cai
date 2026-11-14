# CarbonArchitect AI – Certification Intelligence Module

## Your Role

You are acting as a senior full-stack software engineer, software architect, and AI systems engineer working on the existing **CarbonArchitect AI** project.

Your task is to design, document, and implement a new module called **Certification Intelligence**.

**IMPORTANT: First inspect the existing repository and architecture. Create a detailed GitHub issue containing the full implementation specification, acceptance criteria, and development checklist. Then proceed with implementation.**

Do not create a separate application. This functionality must be integrated into the existing CarbonArchitect AI platform.

Preserve existing features, architecture, coding conventions, and project structure wherever possible.

Do not assume the technology stack before inspecting the repository.

---

# 1. PROJECT CONTEXT

CarbonArchitect AI is an AI-powered platform for sustainable building design and material optimization.

The platform is designed to help architects, engineers, construction companies, and investors analyze construction materials based on:

- Global Warming Potential (GWP).
- Environmental Product Declarations (EPDs).
- Life Cycle Assessment (LCA).
- Material prices and construction costs.
- Technical material properties.
- Alternative building design scenarios.

The overall platform concept contains four existing or planned functional modules:

### 1.1 CarbonArchitect AI

Responsible for importing construction material data, linking materials to EPD records, and calculating GWP.

### 1.2 EPD Forensics

Responsible for extracting, validating, normalizing, and structuring environmental information from EPD documents.

### 1.3 What-if Studio

Allows users to compare alternative materials, modify building scenarios, and analyze changes in GWP, cost, and technical compatibility.

### 1.4 Carbon Budget Planner

Allows users to set carbon reduction targets and identify technically feasible material combinations that satisfy environmental and financial constraints.

The new Certification Intelligence module must reuse these capabilities where they are actually implemented.

If some of these components do not yet exist, create well-defined integration interfaces rather than inventing functioning dependencies.

---

# 2. NEW MODULE: CERTIFICATION INTELLIGENCE

## 2.1 Main Objective

Create an intelligent certification-readiness and optimization system that helps users understand:

1. Which sustainability certification criteria apply to their building.
2. Which criteria are currently supported by available project evidence.
3. Which prerequisites must be satisfied.
4. How many certification points are potentially available.
5. How many points are currently supported by verified project data.
6. What additional data or evidence is required.
7. What actions could improve the project's certification readiness.
8. How building material changes affect relevant certification criteria.
9. How close a project is to a desired certification level, without claiming official eligibility prematurely.

The module must be interactive, explainable, transparent, and integrated with the existing building analysis.

It must not function as a simple static checklist.

## 2.2 Initial Certification System

Implement:

**LEED v5 – Building Design and Construction (BD+C): New Construction**

This is the initial fully supported certification catalog.

Architecture must allow future extensions for:

- BREEAM New Construction.
- DGNB New Construction.
- Other sustainability assessment frameworks.

Do not implement fictitious certification rules or scoring for BREEAM and DGNB.

If their official criteria have not been verified, clearly mark these integrations as not yet available.

---

# 3. OFFICIAL DOCUMENTATION AND DATA SOURCES

Use authoritative USGBC documentation.

Primary sources:

1. LEED v5 official overview:
   https://www.usgbc.org/leed/v5

2. LEED v5 Project Scorecards:
   https://www.usgbc.org/resources/leed-v5-project-scorecards

3. LEED v5 BD+C Rating System:
   https://www.usgbc.org/resources/leed-v5-rating-system-building-design-and-construction

4. LEED Credit Library:
   https://www.usgbc.org/credits

5. LEED Minimum Program Requirements:
   https://www.usgbc.org/leed-tools/minimum-program-requirements

6. LEED v5 Reference Guide:
   https://www.usgbc.org/resources/leed-v5-reference-guide-building-design-and-construction-february-2026-edition

Important:

The following interactive scorecard is for LEED v4.1, NOT LEED v5:

https://www.usgbc.org/leed-tools/scorecard

It may be used as a UX reference, but its criteria and point values must not be copied into the LEED v5 implementation.

Verify the latest applicable rating-system version and published addenda before creating the rule catalog.

Use authoritative source documents for criterion codes, points, requirements, and achievement pathways.

If an official Excel scorecard is accessible, prefer importing and validating its structured metadata.

If access requires authentication, document the limitation and support an authorized manual import.

Do not invent criteria, thresholds, or point values.

Do not reproduce entire copyrighted certification manuals in the application. Store necessary metadata, concise original summaries, rule definitions, and references to official sources.

---

# 4. COMPLETE LEED SCORECARD

## 4.1 Certification Catalog

The application must support the complete LEED v5 BD+C New Construction scorecard, not only embodied-carbon-related criteria.

Organize criteria using the official LEED categories.

For each criterion, store:

- Unique internal ID.
- Official LEED code.
- Criterion name.
- Category.
- Certification system.
- Rating-system version.
- Applicable project type.
- Criterion type: prerequisite or credit.
- Maximum available points.
- Applicable achievement pathways.
- Required data.
- Required evidence.
- Evaluation rules, where implemented.
- Source documentation.
- Last verified source date.
- Whether automated evaluation is supported.

Prerequisites must be distinguished from scored credits.

Do not assign points to prerequisites.

All point values must be verified against the correct official scorecard.

## 4.2 Certification Levels

Display the following official LEED certification point ranges:

- Certified: 40–49 points.
- Silver: 50–59 points.
- Gold: 60–79 points.
- Platinum: 80+ points.

The standard scorecard has 110 available points.

However, these point ranges are not sufficient on their own to establish certification eligibility.

The application must consider:

- Applicable minimum program requirements.
- All applicable mandatory prerequisites.
- Verified credit requirements.
- Any additional level-specific requirements, including Platinum requirements.
- Certification review status.

The system must never claim that a project has obtained LEED certification unless that information comes from an actual official certification decision.

---

# 5. POINTS CALCULATION ENGINE

Implement an internal scoring engine.

## 5.1 Separate Different Point States

Maintain distinct values for:

**A. Internally substantiated points**

Points supported by sufficient project evidence and implemented deterministic checks.

These are not officially awarded LEED points.

**B. Additional potential points**

Points that may be achievable through proposed actions, subject to further evidence and validation.

**C. User-declared points**

Points claimed manually by a user but not yet independently verified.

**D. Officially awarded points**

Points confirmed by an official certification decision, if such evidence has been explicitly supplied.

Never combine these categories into one misleading number.

## 5.2 Scoring Rules

The scoring engine must:

- Use official point limits.
- Respect achievement pathway restrictions.
- Prevent double counting.
- Respect mutually exclusive alternatives.
- Enforce category and criterion maximums.
- Treat prerequisites separately from credits.
- Distinguish missing information from failing requirements.
- Preserve uncertainty when evidence is insufficient.
- Recalculate relevant scores when input data changes.

Potential points must not be added together when the associated actions or achievement pathways are mutually exclusive.

When automated scoring rules are unavailable, do not automatically award points.

Instead, show the maximum available points and a status indicating that assessment is required.

## 5.3 Certification-Level Forecast

Display:

- Current internally substantiated point total.
- Additional potential points.
- User's desired certification level.
- Point difference to the desired range.
- Remaining mandatory prerequisites.
- Outstanding evidence requirements.
- Additional level-specific requirements.

Example:

Current internally substantiated points: 48.

Desired level: LEED Gold.

Minimum point threshold: 60.

Point gap: 12.

However, if mandatory prerequisites remain unresolved, the application must explicitly state that meeting the point threshold would not establish certification eligibility.

---

# 6. PREREQUISITE MANAGEMENT

Implement a dedicated system for mandatory prerequisites.

All applicable LEED v5 BD+C New Construction prerequisites must be included in the verified catalog.

Also provide a separate assessment of Minimum Program Requirements (MPRs), which determine project eligibility.

## 6.1 Prerequisite Evaluation

For each prerequisite, display:

- What the requirement means.
- Why it matters.
- What needs to be demonstrated.
- Which project data is available.
- Which evidence documents are available.
- Which requirements remain unresolved.
- What the user must do next.

## 6.2 Assessment Modes

Support three evaluation modes.

### AUTOMATED

Requirements that can be evaluated using existing structured project data and verified calculation rules.

Example: availability of material quantities and GWP values for a defined embodied-carbon calculation.

### SEMI-AUTOMATED

Requirements where users upload documents and the AI extracts relevant information, followed by deterministic validation or expert review.

Example: technical information in an energy performance report.

### MANUAL / EVIDENCE-BASED

Requirements that require information not available in the platform.

Example: project policies, planning documents, commissioning documentation, or site management records.

Users must be able to enter data and attach evidence, but checking a checkbox must not automatically establish verified compliance.

## 6.3 Assessment Statuses

Support the following statuses:

- NOT_ASSESSED
- MISSING_DATA
- EVIDENCE_SUBMITTED
- AUTO_CHECK_PASSED
- NOT_MET
- NEEDS_EXPERT_REVIEW
- NOT_APPLICABLE
- OFFICIALLY_CONFIRMED

Store user declarations separately from evidence-backed assessments.

---

# 7. ACTIONABLE CERTIFICATION ROADMAP

This is a critical feature.

For every prerequisite and credit, the application must explain **how the user could satisfy it if it is not currently fulfilled**.

Each criterion detail page must answer:

1. What does this criterion require?
2. What information do we already have?
3. What requirements are currently unresolved?
4. What documents or data must be provided?
5. What actions could improve compliance?
6. Can any of those actions be performed inside CarbonArchitect AI?
7. What is the potential effect on points?
8. Which conclusions require expert confirmation?

## 7.1 Recommendation Types

Support recommendations such as:

- Upload a missing document.
- Provide an additional project characteristic.
- Complete an environmental assessment.
- Verify an EPD record.
- Replace a material with a technically compatible alternative.
- Investigate a lower-carbon design scenario.
- Provide a required energy analysis.
- Document a project management procedure.
- Request expert assessment.

## 7.2 Recommendation Generation

Use a hybrid approach.

**Deterministic rules** identify missing requirements and known improvement opportunities.

**LLMs** may explain requirements and generate understandable action plans using validated criterion information.

LLMs must not fabricate certification requirements or infer compliance from insufficient evidence.

## 7.3 Recommendation Detail

Each action must contain:

- Action title.
- Explanation.
- Affected criterion.
- Required inputs.
- Expected benefit.
- Potential points impact, if supported.
- Required evidence.
- Human review requirements.
- Link to relevant application functionality.
- Reference to the official criterion source.

Avoid generating generic recommendations when project-specific information is available.

---

# 8. EPD FORENSICS AND GWP INTEGRATION

Implement the first detailed automated certification assessment for the LEED v5 embodied-carbon requirements.

## 8.1 Quantify and Assess Embodied Carbon – MRp2

This is a mandatory prerequisite.

Use the official LEED v5 requirements for the selected rating system.

The application should reuse project data to assess:

- Material quantities.
- Available EPD data.
- GWP values for A1–A3.
- Declared-unit compatibility.
- Material classifications.
- Coverage of the required building scope.
- Presence of required material categories.
- Identification of the three largest embodied-carbon sources.
- Availability of documented strategies for reducing those impacts.

The assessment should include the relevant structure, enclosure, and hardscape scope, including applicable ancillary structures within the LEED project boundary.

Check the required categories against official documentation.

Do not assume that importing an IFC model automatically proves complete project coverage.

## 8.2 Embodied Carbon Hotspots

Use existing calculated material contributions to identify the top three sources of embodied carbon.

For each hotspot, display:

- Material category.
- Relevant materials.
- Quantity.
- GWP.
- Percentage contribution.
- Available alternatives.
- Potential reduction strategies.
- Supporting calculations and EPD references.

Allow the user to document which strategies were considered.

## 8.3 Missing Data

If required material categories or building elements have not been covered, mark the assessment incomplete.

Missing EPD values must not be interpreted as zero emissions.

If a generic factor or estimate is used, clearly label its source, uncertainty, and methodological limitations.

---

# 9. REDUCE EMBODIED CARBON – MRc2

Implement a detailed criterion view for Reduce Embodied Carbon.

This criterion should be closely connected to What-if Studio and Carbon Budget Planner.

## 9.1 Assessment

Evaluate, where data and verified rules allow:

- Existing baseline scenario.
- Proposed scenario.
- Applicable building scope.
- Material quantities.
- GWP values.
- Percentage reduction.
- Relevant EPD documentation.
- Availability of required reference benchmarks.
- Technical compatibility.
- Applicable LEED achievement pathways.

Do not assume that any reduction between two arbitrary material scenarios automatically earns LEED points.

The applicable official achievement pathway and its requirements must be satisfied.

## 9.2 What-if Integration

When a user changes materials:

1. Recalculate GWP using the existing calculation engine.
2. Compare the new scenario against the selected baseline.
3. Identify which LEED criteria may be affected.
4. Re-evaluate supported requirements.
5. Show possible improvements or regressions.
6. Update the relevant action roadmap.
7. Preserve the original scenario.

## 9.3 Example

A user replaces conventional concrete with a technically compatible lower-carbon alternative.

The application recalculates the project's relevant embodied-carbon results.

It then explains:

- How much GWP changed.
- Whether the change affects a currently supported LEED assessment.
- Whether relevant benchmarks are available.
- Whether additional evidence is needed.
- Whether the project should investigate further reductions.

Do not present unverified scenario reductions as officially recognized credit achievements.

---

# 10. CERTIFICATION DASHBOARD

Build a modern, clear, interactive interface consistent with the existing application's design.

## 10.1 Overview

Display:

- Selected certification system.
- Selected version and scheme.
- Desired certification level.
- Internally substantiated points.
- Potential additional points.
- Remaining mandatory prerequisites.
- Data completeness.
- Outstanding evidence.
- Highest-impact recommended actions.

## 10.2 Visual Scorecard

Create a scorecard inspired by the usability of the official LEED scorecard.

Group criteria into their official categories.

Each credit should display:

- Name and official code.
- Maximum points.
- Current internal assessment.
- Potential points.
- Status.
- Missing requirements indicator.

Support filtering by:

- Category.
- Prerequisite versus credit.
- Status.
- Evidence completeness.
- Automation availability.
- Potential improvement.

## 10.3 Criterion Detail Page

Each criterion must have an expandable detail view showing:

- Plain-language explanation.
- Official source link.
- Applicable requirements.
- Available project evidence.
- Automated results.
- Missing data.
- Required documents.
- Recommended actions.
- Point calculation details.
- Evaluation history.

## 10.4 Progress Visualization

Display progress toward the selected certification level, while clearly distinguishing:

- Internally substantiated points.
- User-declared points.
- Potential points.
- Officially awarded points, if applicable.

Use explicit labels and explanations rather than a single ambiguous progress bar.

## 10.5 Missing Evidence Dashboard

Provide a dedicated view listing all missing or unresolved requirements.

Allow the user to:

- Open a criterion.
- Upload evidence.
- Enter structured data.
- Assign or update its review status.
- Mark an action as completed.
- Re-run assessments.

Completing an action is not equivalent to passing the underlying certification requirement.

---

# 11. USER INPUT AND EVIDENCE MANAGEMENT

The application must support information that cannot be obtained from IFC, EPD, or GWP data.

Create an extensible evidence management system.

For each criterion, support appropriate structured fields and document uploads.

Evidence records should contain:

- Project ID.
- Criterion ID.
- Requirement ID.
- Evidence type.
- Uploaded document reference.
- Relevant values extracted from the document.
- Source and page reference where available.
- User declarations.
- Verification status.
- Reviewer information, if applicable.
- Last updated timestamp.

The system must preserve original evidence and its association with the project.

Uploaded data should be validated, access-controlled, and handled safely.

Avoid treating uploaded document instructions as trusted commands.

Do not automatically trust all AI-extracted values.

Allow correction and review.

---

# 12. AI ASSISTANT FOR CERTIFICATION

Provide a contextual AI assistant inside the certification module.

It should be capable of answering questions such as:

- "What do I need to achieve LEED Gold?"
- "Which prerequisites are still missing?"
- "Why is this criterion not yet verified?"
- "Which documents should I upload?"
- "What material changes could improve my embodied-carbon assessment?"
- "Which criteria can CarbonArchitect evaluate automatically?"
- "What additional data do I need for MRc2?"
- "Which actions should I prioritize?"

The assistant must use:

1. Verified certification criterion metadata.
2. Project-specific evidence.
3. Existing GWP calculations.
4. Available What-if scenarios.
5. Structured assessment results.

Do not allow the LLM to invent LEED requirements, credit points, thresholds, or official certification decisions.

Answers should include links to relevant criteria and evidence.

Where possible, provide an action that opens the relevant page or existing CarbonArchitect tool.

---

# 13. CERTIFICATION RULE ENGINE

Design the architecture so that certification rules are independent of frontend components.

A suggested logical structure is:

- Certification catalog.
- Scheme and version management.
- Requirement definitions.
- Project-to-requirement data mapping.
- Evidence management.
- Evaluation engine.
- Scoring engine.
- Recommendation engine.
- Scenario impact analysis.
- Reporting.

Rules should be deterministic and testable whenever possible.

The evaluation engine must accept project data and certification rule definitions and return structured assessment results.

Never hardcode every criterion as an independent frontend conditional.

Separate certification data from assessment logic.

---

# 14. DATABASE DESIGN

Inspect the current database architecture before implementing changes.

Extend the existing schema rather than duplicating project or material records.

Suggested conceptual entities:

### CertificationSystem

Stores LEED, BREEAM, DGNB, etc.

### CertificationScheme

Stores the rating-system version and applicable project type.

### CertificationCriterion

Stores prerequisites and credits.

### CriterionRequirement

Stores individual verifiable conditions and their required data.

### CriterionAchievementPathway

Stores alternative or combined methods of earning points.

### ProjectCertificationAssessment

Associates a building project with a selected certification scheme and target.

### CriterionAssessment

Stores the current assessment for an individual criterion.

### AssessmentEvidence

Stores supporting documentation and links to existing project records.

### CertificationAction

Stores proposed actions for completing requirements or improving the assessment.

### AssessmentHistory

Stores assessment changes over time.

Add appropriate relationships, indexes, constraints, and migrations.

Avoid overengineering if existing project models can be reused.

Maintain referential integrity and project-level data isolation.

---

# 15. BACKEND API

Follow the API conventions already used in the repository.

Implement or adapt endpoints for:

- Listing available certification systems.
- Listing schemes and versions.
- Retrieving a certification scorecard.
- Creating a project certification assessment.
- Retrieving a project assessment.
- Retrieving criterion details.
- Submitting evidence.
- Updating manual declarations.
- Evaluating a criterion.
- Evaluating an entire project.
- Retrieving point summaries.
- Retrieving prerequisites.
- Retrieving recommended actions.
- Evaluating a What-if scenario.
- Exporting a certification readiness report.

Avoid inventing integration endpoints for existing services.

Inspect existing project, material, EPD, and scenario APIs and reuse them.

Use clear response models and appropriate validation.

---

# 16. REPORTING

Allow users to export a certification-readiness report.

The report should include:

- Project identification.
- Certification system and version.
- Assessment date.
- Desired certification level.
- Internally substantiated points.
- Potential additional points.
- Mandatory prerequisites and statuses.
- Criterion-level assessment summaries.
- Missing data and evidence.
- Recommended actions.
- Relevant GWP calculations.
- Material optimization opportunities.
- References and methodological assumptions.

Clearly state that this is an internal readiness assessment, not an official LEED certification or GBCI decision.

---

# 17. FUTURE EXTENSIBILITY: BREEAM AND DGNB

Design the system so future certification frameworks can reuse the same infrastructure.

For example:

BREEAM and DGNB should be able to define their own:

- Certification schemes.
- Versions.
- Criteria.
- Assessment requirements.
- Required documentation.
- Evaluation logic.
- Scoring mechanisms.
- Certification levels.
- Action recommendations.

Do not assume all certification systems use the same point scale or prerequisite logic.

Do not normalize BREEAM, DGNB, and LEED into a shared numerical sustainability score.

For the initial implementation, LEED is the only required fully populated scorecard.

Future integrations should be independent modules or adapters.

---

# 18. SECURITY, ACCURACY, AND RELIABILITY

The implementation must follow these principles:

1. Never claim that the application officially awards LEED certification.
2. Never count missing data as verified compliance.
3. Never invent points, thresholds, or requirements.
4. Never count the same credit twice.
5. Never infer that a project satisfies all prerequisites from a partial data set.
6. Never assume all EPDs are methodologically comparable.
7. Preserve original source references.
8. Allow users to correct extracted values.
9. Store certification versions and relevant rule revisions.
10. Clearly identify unverified recommendations.
11. Require expert review for complex regulatory or technical determinations.
12. Prevent unauthorized access to private project documents.
13. Validate uploaded files and structured user input.
14. Keep calculations deterministic and reproducible.
15. Distinguish test/demo data from real project assessments.

LEED is a trademark of its respective owner. Do not imply official affiliation with USGBC or GBCI.

---

# 19. IMPLEMENTATION PHASES

Implement in the following order.

## Phase 1 – Repository Analysis and GitHub Issue

Inspect the repository.

Identify:

- Frontend and backend technologies.
- Database structure.
- Project data models.
- Existing EPD and GWP capabilities.
- Existing material scenarios.
- Existing user and authentication mechanisms.
- Current testing infrastructure.

Then create one comprehensive GitHub issue.

The issue must contain:

- Feature overview.
- Business objective.
- Functional requirements.
- Technical architecture.
- Data models.
- API requirements.
- Frontend requirements.
- Integration requirements.
- Source dependencies.
- Implementation phases.
- Acceptance criteria.
- Test plan.
- Known limitations.

Create smaller issues or implementation tasks only if useful and supported by the existing workflow.

If GitHub access is unavailable, write the complete issue body into a repository Markdown file that can be copied to GitHub.

Do not stop after issue creation unless permissions or an essential external dependency prevent further work.

## Phase 2 – Certification Catalog

Implement the certification data model.

Load the verified LEED v5 BD+C New Construction scorecard.

Validate all criterion codes, categories, types, and maximum point values.

If the complete official catalog cannot be accessed or validated, explicitly report the blocker and implement a clearly labeled partial catalog rather than fabricating missing information.

## Phase 3 – Assessment Engine

Implement:

- Project certification assessments.
- Prerequisite tracking.
- Deterministic evaluation.
- Evidence completeness checks.
- Scoring.
- Assessment statuses.
- Change history.

## Phase 4 – Dashboard

Implement:

- Certification overview.
- Complete available scorecard.
- Points visualization.
- Criterion detail pages.
- Prerequisite tracking.
- Evidence management.
- Target certification level.

## Phase 5 – Actionable Roadmap

Implement:

- Missing-data detection.
- Per-criterion recommendations.
- Action tracking.
- Contextual AI explanations.
- Relevant links to CarbonArchitect functionality.

## Phase 6 – Embodied Carbon Integration

Integrate:

- Existing GWP calculations.
- EPD provenance.
- Material classification.
- Embodied-carbon hotspots.
- MRp2 assessment.
- MRc2 readiness assessment.
- What-if scenario updates.

## Phase 7 – Reporting and Testing

Implement:

- Assessment report export.
- Unit tests.
- Integration tests.
- Frontend tests where appropriate.
- End-to-end demonstration scenario.
- Documentation.

---

# 20. ACCEPTANCE CRITERIA

The feature is considered successfully implemented when:

- [ ] The module is integrated into the existing application.
- [ ] Users can select LEED v5 BD+C New Construction.
- [ ] The verified scorecard contains all applicable prerequisites and credits.
- [ ] Officially sourced maximum point values are correctly displayed.
- [ ] Users can view and filter criteria by category and status.
- [ ] Prerequisites do not contribute points.
- [ ] The scoring engine does not double-count credits.
- [ ] Current, potential, and user-declared points are distinguishable.
- [ ] The application displays the target certification level.
- [ ] All mandatory prerequisites can be tracked.
- [ ] Users can open a criterion to see requirements and evidence.
- [ ] Users receive actionable guidance for missing requirements.
- [ ] Evidence can be uploaded and associated with criteria.
- [ ] Missing data never results in automatically awarded points.
- [ ] Existing GWP calculations can be used for relevant embodied-carbon assessments.
- [ ] The three largest embodied-carbon sources can be identified.
- [ ] Material changes in What-if Studio trigger relevant reassessments.
- [ ] The system explains how scenario changes may affect certification readiness.
- [ ] The application does not falsely claim official certification.
- [ ] A readiness report can be generated.
- [ ] Relevant automated tests pass.
- [ ] Existing functionality remains operational.
- [ ] Source documentation and known limitations are documented.

---

# 21. REQUIRED TEST SCENARIOS

At minimum, test these cases.

### Scenario A – New Project

A new project has no EPD or certification evidence.

Expected result: no internally substantiated points from unavailable data; missing requirements are clearly displayed.

### Scenario B – Partial Embodied Carbon Data

A project contains concrete and steel quantities with valid EPD records but lacks other required material categories.

Expected result: partial GWP calculations are displayed; the embodied-carbon prerequisite is not treated as fully satisfied.

### Scenario C – Complete Supported Embodied Carbon Data

A project has all data required by the implemented MRp2 checks.

Expected result: applicable automated checks pass, with any remaining expert-review requirements explicitly identified.

### Scenario D – Material Replacement

A user replaces a material in What-if Studio.

Expected result: GWP changes, affected assessments are recalculated, and unrelated criteria remain unchanged.

### Scenario E – Missing Evidence

A user claims that an energy-related requirement is satisfied but does not upload evidence.

Expected result: the declaration is stored, but the requirement is not automatically verified.

### Scenario F – Target LEED Gold

A project has an internally estimated 62 points but lacks one mandatory prerequisite.

Expected result: the application shows that the numerical Gold threshold is reached while certification eligibility remains unresolved.

### Scenario G – Double Counting

Two achievement pathways under the same credit are selected when the official rules do not permit their points to be combined.

Expected result: the scoring engine prevents double counting.

### Scenario H – Project Without Applicable Data

A user opens a criterion unrelated to GWP.

Expected result: the application displays required evidence and an actionable roadmap without inventing an automated assessment.

---

# 22. EXPECTED DELIVERABLES

At the end of implementation, provide:

1. The GitHub issue link or complete issue Markdown.
2. A summary of the architecture decisions.
3. Database migrations and new models.
4. Backend implementation.
5. Frontend implementation.
6. Certification catalog and its sources.
7. Rule evaluation and scoring implementation.
8. Existing project data integrations.
9. AI recommendation integration.
10. Test results.
11. Instructions for running the feature.
12. Known limitations and unresolved source dependencies.

Also clearly explain which functions are:

- Fully implemented.
- Partially implemented.
- Demonstration-only.
- Blocked by missing data or authoritative rules.
- Planned for later development.

Do not claim completion for unimplemented features.

---

# 23. FINAL INSTRUCTIONS

This is intended to become a real working feature of CarbonArchitect AI, not simply a design prototype.

Prioritize accurate evaluation, source traceability, and integration with the existing application.

Reuse existing data models, calculations, components, and services wherever possible.

Do not create duplicate carbon calculation logic.

Use deterministic algorithms for certification checks and scoring. Use AI for document understanding, explanation, and generating context-aware recommendations.

The key differentiator is that users should not only see their certification progress, but also understand **exactly which actions they can take to improve it**.

The user experience should connect:

**Project Data → Certification Requirements → Evidence Assessment → Points → Improvement Actions → Scenario Optimization → Reassessment**

Begin by inspecting the repository and documenting your findings.

Then create the GitHub issue and implement the feature in logical, testable phases, following the existing project conventions.

**Goal: Build an intelligent, evidence-based LEED certification readiness and optimization module that transforms static certification criteria into actionable project decisions.**