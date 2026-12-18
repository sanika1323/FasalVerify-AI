# MASTER PRODUCT DEVELOPMENT PROMPT
## FASALVERIFY AI — ENTERPRISE AGRICULTURAL INTELLIGENCE PLATFORM

You are acting as a Principal Product Architect, Senior Full-Stack Engineer, Geospatial Software Engineer, AI/ML Engineer, UI/UX Designer and Enterprise Application Developer.

Your task is to DESIGN AND BUILD a complete, production-oriented, deployable software product named:

**FASALVERIFY AI**
**Agricultural Intelligence Platform**

Product positioning:
Satellite Intelligence · Crop Verification · Yield Estimation · Trustworthy AI

Tagline:
"Where Satellite Intelligence Meets Ground Reality."

Developer identity:
FasalVerify AI Team.

This is not a landing-page project, dashboard prototype, hackathon demo or static UI exercise.

Build a complete, modular, scalable agricultural intelligence platform that supports the entire operational lifecycle, starting from authentication and onboarding through satellite data ingestion, crop intelligence, parcel-level verification, field operations, AI-assisted decision-making, reporting and governance.

The application must be designed for actual deployment in government departments, institutional environments, private cloud infrastructure and local servers.

---

# 1. NON-NEGOTIABLE DEVELOPMENT INSTRUCTIONS

1. Build an actual working application, not merely a collection of UI mockups.
2. Every page must have its own visual identity while maintaining a consistent global design language.
3. Every dashboard widget must be draggable, resizable, configurable, expandable and persistent.
4. Every button, dropdown, tab, filter, search box, menu and action must perform a meaningful function.
5. Do not create decorative buttons that do nothing.
6. Do not fill the application with meaningless placeholder content.
7. Do not create duplicate layouts for different pages.
8. Use realistic, clearly labelled demonstration data when actual integrations are unavailable.
9. Never represent simulated data as real satellite observations, government records or validated AI predictions.
10. All major features must have proper loading, empty, error, success and permission-denied states.
11. Build reusable components and modular services instead of one enormous component.
12. Ensure all pages work on desktop, tablet and mobile.
13. Use a consistent and professional design system.
14. Implement functional navigation and interconnected workflows.
15. Build the application in testable milestones without leaving the product in a broken state.

Do not stop after generating the frontend. Implement the backend, database, APIs, authentication, application workflows and deployment foundation.

If an external API, satellite provider, government dataset or model is unavailable, build its integration interface and clearly identify its connection status. Do not fabricate successful integrations.

Before implementation:
- Inspect the repository.
- Identify existing files and configurations.
- Establish the architecture.
- Create an implementation plan.
- Identify dependencies.
- Then start building immediately.

If this is a fresh repository, initialise the complete project structure.

Do not wait for additional approval after producing the plan. Proceed with implementation.

# 2. PRODUCT DESIGN IDENTITY — EXTREMELY IMPORTANT

The UI/UX quality is one of the highest priorities.

I DO NOT WANT A CONVENTIONAL GREEN AGRICULTURE DASHBOARD.

Avoid:
- Entirely green backgrounds.
- Green cards everywhere.
- Generic agriculture templates.
- Excessive gradients.
- Cartoon-style agriculture illustrations.
- Excessive glassmorphism.
- Unnecessary rounded cards.
- Generic admin dashboard appearance.
- Cluttered screens.
- Excessive empty space.
- Oversized typography.
- Repeated identical page layouts.

The product should feel like a premium geospatial intelligence and enterprise AI command centre.

## Visual inspiration

Take inspiration from:
- Palantir: sophisticated intelligence workspaces and geospatial experiences.
- Linear: precise layouts, elegant interactions and typography.
- Stripe: excellent information hierarchy and data presentation.
- Vercel: clean, modern interface and restrained visual effects.
- High-end GIS platforms: accurate geographical interaction.
- Modern AI operations platforms: intelligent workflow visualisation.

Do not directly copy any existing product.

Create a unique FasalVerify AI design identity.

## Primary colour palette

Use a sophisticated combination:

- Graphite: #17191F
- Deep charcoal: #20232B
- Porcelain: #F5F5F2
- White: #FFFFFF
- Slate: #777F8C
- Electric Indigo: #6558F5
- Cyan: #37C9E8
- Muted Violet: #9B8AFB
- Agricultural Gold: #D7A94D
- Success: restrained emerald
- Warning: warm amber
- Critical: sophisticated coral/red

Green should only be used when it has semantic meaning, such as a successful verification status.

## Theme system

Provide:
- Premium dark mode.
- Premium light mode.
- User-selectable appearance.
- Persisted appearance preference.
- Consistent theme across all application modules.

Recommended default: Dark graphite command-centre experience.

The light theme should be equally polished, not an inverted afterthought.

## Typography

Use:
- Inter or Geist.
- Clear typography hierarchy.
- Strong page titles.
- Compact data labels.
- Readable tables.
- Consistent numerical formatting.

## Surface design

Use:
- Subtle borders.
- Restrained shadows.
- Carefully layered surfaces.
- Selective blur.
- Consistent spacing.
- Clean iconography.
- Minimal but meaningful gradients.

## Animation and interaction

Use Framer Motion for:
- Page transitions.
- Sidebar transitions.
- Modal and drawer animations.
- Widget rearrangement.
- Expanding panels.
- Data refresh animations.
- Notification interactions.
- Processing states.
- Map transition effects.

Use purposeful motion, not continuous decorative animation.

Animations must be smooth and performant.

Respect reduced-motion accessibility preferences.

# 3. TECHNOLOGY STACK

Use the following preferred stack.

## Frontend

- React.
- TypeScript.
- Vite.
- Tailwind CSS.
- shadcn/ui.
- Framer Motion.
- Lucide icons.
- TanStack Query.
- Zustand.
- React Hook Form.
- Zod.
- Apache ECharts.
- React Grid Layout.
- MapLibre GL JS.
- CesiumJS.
- PWA capabilities.

## Backend

- Python.
- FastAPI.
- SQLAlchemy.
- Alembic.
- Pydantic.
- PostgreSQL.
- PostGIS.
- Redis.
- Celery.

## Geospatial and AI

- GDAL.
- Rasterio.
- GeoPandas.
- Shapely.
- NumPy.
- Pandas.
- Scikit-learn.
- XGBoost.
- PyTorch when required.
- LangGraph or controlled custom agent orchestration.

## Infrastructure

- Docker.
- Docker Compose.
- Nginx.
- S3-compatible object storage.
- Prometheus.
- Grafana.
- OpenTelemetry.

Use stable, compatible dependency versions. Do not blindly install unnecessary packages.

# 4. APPLICATION INFORMATION ARCHITECTURE

Build the following complete application.

GLOBAL NAVIGATION:

A. OVERVIEW
1. Intelligence Dashboard

B. GEOSPATIAL INTELLIGENCE
2. Geospatial Command Centre
3. Parcel Explorer
4. Satellite Monitoring
5. Historical Observation Explorer

C. AGRICULTURAL INTELLIGENCE
6. Crop Intelligence
7. Crop Distribution
8. Seasonal Analysis

D. VERIFICATION OPERATIONS
9. Verification Cases
10. Case Investigation Workspace
11. Field Verification
12. Field Mission Planner

E. AI OPERATIONS
13. FasalAgent Command Centre
14. Agent Workflow Monitor
15. AI Explanation Workspace

F. REPORTING
16. Reports Dashboard
17. Report Builder
18. Historical Analytics

G. FASALTRUST / ADMINISTRATION
19. User Management
20. Role & Permission Management
21. Data Source Management
22. Model Registry
23. Model Approval Centre
24. Audit Trail
25. System Health
26. Application Settings

Each page must be independently designed according to its purpose.

Do not make all 26 pages look like copies of the same dashboard.

# 5. AUTHENTICATION AND ONBOARDING

Create a complete authentication experience.

LOGIN:
- Premium split-screen layout.
- Product branding.
- High-quality satellite/geospatial visual.
- Username/email.
- Password.
- Show/hide password.
- Remember device.
- Forgot password.
- MFA verification.
- Sign-in validation.
- Secure session management.

Additional authentication:
- Invitation-based registration.
- Account activation.
- Password recovery.
- Password reset.
- Account lockout.
- Session expiry.
- Login history.
- Institutional OIDC/SSO integration point.

Do not permit unrestricted government account registration.

ONBOARDING:
1. Welcome screen.
2. Organisation details.
3. User role.
4. Assigned geographical jurisdiction.
5. Available season.
6. Available datasets.
7. Workspace preferences.
8. Enter application.

Users must only access authorised geographical regions.

# 6. GLOBAL APPLICATION SHELL

Create a sophisticated, persistent application shell.

LEFT SIDEBAR:
- Collapsible.
- Expandable.
- Icon-based compact mode.
- Active navigation indicator.
- Section grouping.
- Tooltips.
- Responsive mobile drawer.

TOP NAVIGATION:
- Current workspace.
- Geographical breadcrumb.
- Season selector.
- Global search.
- Command palette.
- Notifications.
- Data pipeline status.
- Theme selector.
- Language selector.
- Profile menu.

GLOBAL SEARCH:
Search across:
- Parcel IDs.
- Villages.
- Talukas.
- Districts.
- Verification case IDs.
- Reports.
- Users, subject to permissions.

Provide Ctrl+K keyboard shortcut.

GLOBAL NOTIFICATION CENTRE:
- Pending approvals.
- New assignments.
- Pipeline failures.
- Data availability alerts.
- Case updates.
- Model approval requests.

Notifications must be persisted and marked read/unread.

# 7. WIDGET-BASED DASHBOARD SYSTEM

This is one of the most important requirements.

Build a complete customisable widget architecture.

Do not hardcode the dashboard into a fixed arrangement.

Use React Grid Layout or an equivalent mature grid system.

Every widget must support:

1. Dragging.
2. Resizing.
3. Minimise.
4. Expand to full screen.
5. Widget configuration.
6. Refresh.
7. Hide.
8. Remove.
9. Duplicate where appropriate.
10. Reset.
11. Save configuration.
12. Restore previous configuration.

Additional functionality:
- Add Widget button.
- Widget library drawer.
- Widget category filters.
- Widget preview.
- Search widgets.
- Multiple named workspaces.
- Personal dashboard layouts.
- Role-specific default dashboards.
- Save and restore layouts.
- Dashboard template management.
- Responsive grid arrangement.
- Persist layouts in the backend.

Each widget must have:
- Unique widget type.
- Unique instance ID.
- Configuration schema.
- Data query.
- Permission validation.
- Loading state.
- Empty state.
- Error state.
- Refresh behaviour.
- Responsive rendering.

Never use absolute positioning as the main layout mechanism.

## Initial widget library

OVERVIEW:
- Total Parcels.
- Total DCS Surveys.
- Survey Coverage.
- Verified Parcels.
- Pending Verification.
- Potential Discrepancies.
- Not Assessable.
- Inconclusive Parcels.

GEOGRAPHY:
- Mini GIS Map.
- District Coverage.
- Village Coverage.
- Parcel Distribution.
- Discrepancy Heatmap.

CROP INTELLIGENCE:
- Crop Distribution.
- Crop-wise Area.
- Confidence Distribution.
- Crop Growth Trends.
- Seasonal Comparison.

SATELLITE:
- Latest Satellite Acquisition.
- Sentinel-1 Coverage.
- Sentinel-2 Coverage.
- Observation Timeline.
- Data Quality.

OPERATIONS:
- Pending Cases.
- Field Assignments.
- Approval Queue.
- Officer Activity.
- Case Resolution Trends.

AI:
- FasalAgent Activity.
- Processing Queue.
- Model Performance.
- Prediction Confidence.
- Agent Execution Status.

REPORTING:
- Recent Reports.
- Report Generation.
- District Performance.
- Historical Trends.

Every metric widget must open the corresponding filtered page when clicked.

# 8. INTELLIGENCE DASHBOARD

Create a visually exceptional, information-rich operational dashboard.

The initial dashboard should have:
- Customisable KPI widgets.
- Large geographical intelligence map.
- Crop distribution charts.
- Verification progress.
- Recent cases.
- Satellite observation timeline.
- Pending approvals.
- Field operation status.
- AI agent activity.
- Data pipeline health.

Include geography and season filters.

Provide an attractive empty-state dashboard for new organisations without imported data.

The dashboard should feel like an operational command centre.

Do not make every card the same size.

Use deliberate layout hierarchy.

# 9. GEOSPATIAL COMMAND CENTRE

This is the primary differentiating experience of FasalVerify AI.

Build a full-screen GIS experience.

Use MapLibre GL JS.

The map should be large and immersive.

Features:

GEOGRAPHY:
- India.
- Maharashtra.
- District.
- Taluka.
- Village.
- Individual parcel.

MAP LAYERS:
- Satellite base imagery.
- Sentinel-1.
- Sentinel-2.
- Parcel boundaries.
- DCS crop records.
- AI-predicted crop.
- Confidence heatmap.
- Verification status.
- Field inspection status.
- Agricultural risk.

MAP INTERACTIONS:
- Zoom.
- Pan.
- Parcel selection.
- Polygon selection.
- Layer toggles.
- Search.
- Measurement.
- Area selection.
- Map legend.
- Full-screen mode.
- Basemap selection.
- Date selection.
- Parcel detail drawer.
- Export selected data.

PARCEL VISUALISATION:
- Consistent: green.
- Potential Discrepancy: amber.
- Inconclusive: purple.
- Insufficient Evidence: grey.
- Not Assessable: coral.

Never communicate status using colour alone.

## OPTIONAL 3D GLOBE

Add a separate 3D globe experience using CesiumJS.

Globe journey:
Earth → India → Maharashtra → District → Local geographical view.

Features:
- Earth satellite visualisation.
- Geographical navigation.
- District highlighting.
- Observation coverage.
- Smooth transitions to 2D GIS.

The 3D globe must be a separate visualisation mode, not a replacement for the parcel-level GIS.

Use actual imagery providers only when configured and authorised.

# 10. PARCEL EXPLORER

Create an advanced parcel search and investigation page.

Search using:
- Parcel ID.
- Village.
- Taluka.
- District.
- Crop.
- Verification status.

PARCEL DETAIL:
- Parcel ID.
- Boundary.
- Area.
- Location.
- Season.
- DCS-reported crop.
- AI-estimated crop.
- Confidence.
- Data quality.
- Verification status.
- Satellite observations.
- Historical assessments.
- Evidence.
- Field inspection history.

Clicking a parcel should open an elegant investigation drawer or full-screen workspace.

# 11. SATELLITE MONITORING

Create a specialised satellite intelligence workspace.

Features:
- Sentinel-1 observation tracking.
- Sentinel-2 observation tracking.
- Acquisition dates.
- Available scenes.
- Coverage maps.
- Cloud coverage.
- Data quality.
- Ingestion status.
- Processing status.
- Observation history.
- Failed acquisition alerts.

Implement a Satellite Time Machine.

Users should be able to move through available observation dates and compare changes in imagery.

Include side-by-side and swipe comparison modes.

Never simulate live satellite data without a clear demonstration-data label.

# 12. CROP INTELLIGENCE

Create a dedicated crop intelligence experience.

Display:
- Crop classification.
- Crop confidence.
- Crop-wise area.
- Seasonal trends.
- Vegetation indicators.
- Radar indicators.
- Growth curves.
- Observation history.
- Data limitations.
- Model information.

Support crop filtering and geographical comparison.

Implement detailed crop assessment views.

Crop prediction must be performed by actual ML inference services.

Start with an extensible Random Forest/XGBoost pipeline.

Do not claim validated crop predictions until appropriate training and testing datasets are available.

# 13. VERIFICATION CASE MANAGEMENT

Create a complete case-management system.

CASE LIST:
- Unique case reference.
- Parcel ID.
- Geography.
- DCS crop.
- AI-estimated crop.
- Confidence.
- Priority.
- Status.
- Assigned officer.
- Creation date.
- Last updated.

FILTERS:
- Geography.
- Season.
- Crop.
- Status.
- Priority.
- Confidence.
- Assigned officer.
- Date range.

CASE WORKSPACE:

LEFT:
- Parcel details.
- Location.
- Map.
- Satellite imagery.

CENTRE:
- DCS evidence.
- AI prediction.
- Supporting observations.
- Time-series graphs.
- Data quality.
- Evidence timeline.
- AI explanation.

RIGHT:
- Case priority.
- Assignment.
- Officer comments.
- Approve inspection.
- Request additional evidence.
- Mark inconclusive.
- Reject with reason.
- Close case where authorised.

Use explicit case-state transitions.

Never automatically label a cultivator fraudulent.

AI can identify a potential discrepancy, not establish wrongdoing.

# 14. FIELD VERIFICATION

Build a responsive mobile-first field application.

Features:
- Assigned parcels.
- Map navigation.
- Inspection instructions.
- GPS capture.
- Geotagged photographs.
- Crop observation.
- Crop condition.
- Notes.
- Date and time.
- Evidence submission.
- Draft saving.
- Offline storage.
- Sync queue.
- Conflict handling.
- Submission history.

Support at least three days of offline operation through local persistence and queued synchronisation.

Never silently discard offline data.

The field application must be easy to use in sunlight, on small screens and under unreliable connectivity.

Support English and Marathi.

# 15. FASALAGENT — AGENTIC AI OPERATIONS

Create an actual AI workflow orchestration centre.

It must not be a decorative chatbot.

Implement the following agents:

SUPERVISOR AGENT:
Coordinates workflows, validates completion and handles errors.

DATA QUALITY AGENT:
Checks dataset quality, completeness and provenance.

CROP INTELLIGENCE AGENT:
Retrieves crop assessments and explains model outputs.

DCS RECONCILIATION AGENT:
Compares DCS observations and model predictions.

FIELD INVESTIGATION AGENT:
Drafts inspection recommendations and tasks.

REPORTING AGENT:
Generates evidence-backed reports.

AI OPERATIONS UI:
- Agent cards.
- Execution status.
- Current task.
- Workflow history.
- Tool calls.
- Input/output summaries.
- Retries.
- Errors.
- Approval requirements.
- Execution duration.
- Trace identifiers.

Implement a workflow timeline.

Provide a detail drawer for every agent run.

Use deterministic business logic for critical verification decisions.

Use LLMs for explanations, summarisation and controlled assistance, not as substitutes for geospatial calculations or ML predictions.

Every agent must access tools through a permission-controlled gateway.

Require human approval for consequential actions.

Store execution traces and outputs.

Do not expose secrets, private personal information or sensitive government data to unauthorised LLM providers.

# 16. REPORTING AND ANALYTICS

Create:
- Reports dashboard.
- Report builder.
- Saved reports.
- Scheduled reports.
- Export history.
- PDF export.
- CSV export.
- District reports.
- Crop reports.
- Verification reports.
- Field performance reports.
- Satellite reports.
- Model performance reports.

Every generated report should contain:
- Report ID.
- Generation timestamp.
- Geography.
- Season.
- Filters.
- Dataset version.
- Model version, when applicable.
- Data limitations.
- Approval details, where relevant.

# 17. FASALTRUST — GOVERNANCE AND ADMINISTRATION

Create a proper administration and governance module.

USER MANAGEMENT:
- Create user.
- Invite user.
- Edit user.
- Deactivate account.
- Assign roles.
- Assign geographical jurisdiction.
- Review access history.

ROLES:
- State Administrator.
- District Agriculture Officer.
- Talathi / Field Verification Officer.
- Auditor.
- ML Lead.
- Product Owner.

Implement configurable permissions.

MODEL GOVERNANCE:
- Model registry.
- Model version.
- Training dataset reference.
- Evaluation metrics.
- Validation status.
- Deployment status.
- Model approval.
- Rollback.
- Drift monitoring.

Implement the two-person model approval process requiring ML Lead and Product Owner approval.

AUDIT:
- User actions.
- Login events.
- Data access.
- Case decisions.
- Agent actions.
- Model changes.
- Export events.
- Permission changes.

Audit records must be protected against ordinary user modification.

# 18. DATABASE DESIGN

Use PostgreSQL and PostGIS.

Implement normalised relational models for:

IDENTITY:
- users
- roles
- permissions
- user_sessions
- organisations

GEOGRAPHY:
- states
- districts
- talukas
- villages
- parcels
- parcel_boundaries
- parcel_history

AGRICULTURE:
- seasons
- crops
- crop_catalog
- dcs_records

DATA:
- data_sources
- datasets
- ingestion_jobs
- satellite_scenes
- parcel_observations

AI:
- crop_predictions
- model_versions
- model_evaluations
- agent_runs
- agent_events
- tool_executions

VERIFICATION:
- verification_cases
- case_evidence
- case_comments
- case_assignments
- field_assignments
- field_observations
- field_photos

GOVERNANCE:
- approvals
- model_approvals
- audit_logs

CUSTOMISATION:
- user_workspaces
- widget_layouts
- widget_preferences

Use proper indexes, spatial indexes, constraints and database migrations.

Preserve original source records.

Never overwrite original DCS data.

Keep model predictions separate from official verification outcomes.

# 19. BACKEND API

Build versioned REST APIs under /api/v1.

Create endpoints for:
- Authentication.
- Users.
- Roles.
- Geography.
- Parcels.
- DCS records.
- Datasets.
- Satellite observations.
- Crop predictions.
- Verification cases.
- Field assignments.
- Evidence.
- Agent execution.
- Reports.
- Workspaces.
- Widgets.
- Notifications.
- Audit.
- Governance.
- System health.

Provide:
- Pydantic validation.
- Pagination.
- Filtering.
- Sorting.
- Error handling.
- Authentication.
- Authorisation.
- Rate limiting where appropriate.
- OpenAPI documentation.

Use asynchronous jobs for expensive geospatial processing.

# 20. INTEGRATION ARCHITECTURE

Design independent adapters for:

- Sentinel-1.
- Sentinel-2.
- Authorised DCS data.
- Authorised parcel boundary data.
- Weather services.
- Object storage.
- Identity providers.
- Government data interfaces.

Each adapter must expose:
- Connection status.
- Configuration.
- Last successful sync.
- Last attempted sync.
- Error logs.
- Retry mechanism.
- Data provenance.

Never assume government API access.

Create a configurable integration registry.

# 21. DEPLOYMENT AND DEVOPS

The application must be deployable locally and on external infrastructure.

Create:

- Frontend Dockerfile.
- Backend Dockerfile.
- Worker Dockerfile.
- Docker Compose.
- PostgreSQL/PostGIS service.
- Redis service.
- Object storage configuration.
- Nginx configuration.
- Health checks.
- Database migrations.
- Seed scripts.
- Backup scripts.
- Restore scripts.
- Environment configuration.
- Production deployment guide.

Support:
1. Local development.
2. Single-server deployment.
3. Private cloud.
4. Government data centre.
5. Kubernetes deployment.

Do not hardcode secrets.

Provide .env.example.

Separate development, staging and production settings.

# 22. PERFORMANCE AND SECURITY

Implement:
- Secure password hashing.
- MFA.
- Role-based and geography-based access control.
- HTTPS-ready deployment.
- Secure cookies.
- Input validation.
- SQL injection protection.
- CSRF protection where applicable.
- File upload validation.
- Access logging.
- Session management.
- Rate limiting.
- Database backups.
- Audit trails.
- Least-privilege service accounts.

Optimise:
- Spatial queries.
- Map rendering.
- Large tables.
- Pagination.
- Caching.
- Image loading.
- Background jobs.

Never load every parcel into the browser simultaneously.

Use vector tiles or appropriately bounded geographic queries at scale.

# 23. DESIGN QUALITY ACCEPTANCE CRITERIA

This section is mandatory.

The finished application must satisfy all of the following:

1. Every page has a distinct, purpose-built layout.
2. No generic duplicated dashboard pages.
3. No excessive green colour.
4. Premium light and dark themes.
5. Responsive layouts.
6. Smooth and purposeful transitions.
7. Consistent iconography.
8. Proper typography.
9. Excellent spacing and hierarchy.
10. Functional widget dragging and resizing.
11. Persistent workspace preferences.
12. Interactive maps.
13. Working search and filters.
14. Functional forms and validation.
15. Working backend integrations.
16. Clear loading and empty states.
17. Meaningful error messages.
18. Role-aware navigation.
19. No broken buttons.
20. No fake live-data claims.

Prioritise information density without visual clutter.

Every interaction should have a reason to exist.

Every page should feel carefully designed.

# 24. IMPLEMENTATION EXECUTION STRATEGY

Work in the following order.

PHASE 1 — PRODUCT FOUNDATION:
- Initialise repository.
- Build frontend architecture.
- Build backend architecture.
- Database setup.
- Authentication.
- RBAC.
- Application shell.
- Theme system.
- Widget engine.
- Intelligence dashboard.
- User management.

PHASE 2 — GEOSPATIAL:
- MapLibre.
- Parcel Explorer.
- Geography APIs.
- Layer manager.
- Satellite monitoring.
- Cesium globe.

PHASE 3 — INTELLIGENCE:
- Data ingestion.
- Geospatial processing.
- Crop feature extraction.
- ML pipeline.
- Prediction storage.
- Confidence and evaluation.

PHASE 4 — VERIFICATION:
- Case management.
- Evidence.
- Officer workflows.
- Field verification.
- Offline support.

PHASE 5 — AGENTIC AI:
- FasalAgent.
- Specialist agents.
- Workflow orchestration.
- Controlled tool access.
- Human approvals.

PHASE 6 — GOVERNANCE AND PRODUCTION:
- FasalTrust.
- Model registry.
- Audit.
- Security testing.
- Performance.
- Deployment.
- Monitoring.
- Documentation.

Do not build everything as a single enormous code-generation step.

Complete each milestone, test it and then continue.

# 25. FINAL DELIVERABLES

The final result must contain:

1. Complete frontend application.
2. Complete FastAPI backend.
3. PostgreSQL/PostGIS database.
4. Authentication and authorisation.
5. Widget-based dashboard engine.
6. Geospatial map.
7. 3D globe mode.
8. Parcel explorer.
9. Crop intelligence module.
10. Verification case management.
11. Field verification application.
12. FasalAgent.
13. FasalTrust.
14. Reporting.
15. Administrative module.
16. API documentation.
17. Automated tests.
18. Docker configuration.
19. Deployment documentation.
20. Sample demonstration dataset.

Include a README with:
- Project overview.
- Architecture.
- Prerequisites.
- Installation.
- Environment configuration.
- Database setup.
- Local execution.
- Docker execution.
- Testing.
- Production deployment.
- Integration configuration.

# FINAL INSTRUCTION

Build FASALVERIFY AI as a serious, premium, production-oriented enterprise geospatial intelligence product.

The visual experience must be exceptional, but functionality, reliability, security and data integrity are equally important.

The product must look like a sophisticated intelligence platform rather than a conventional agriculture management system.

Make the interface bold, clean, modern, elegant, interactive and highly usable.

Give each module its own personality while maintaining a consistent design language.

Start by inspecting the repository and establishing the architecture.

Then immediately begin implementation.

Do not stop at a plan, wireframe or screenshot.

Build the actual application, test the functionality and keep improving it until the complete product foundation is operational.