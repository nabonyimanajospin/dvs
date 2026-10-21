# PORTAL UX NOTES

This document logs UX features, UI components, and design decisions that were implemented as helpful additions but were not explicitly requested in the original specifications.

### 1. Chat Widget / Support Contact Panel
- **Description**: A floating "Want to talk to admin?" bubble that appears for institution admins, allowing them to send support messages directly from the dashboard.
- **Location**: `dvs-frontend/components/dashboard/SupportContactGate.tsx` and `SupportContactPanel.tsx`.
- **Note**: This was added as an unrequested feature to facilitate communication between institutions and the platform admin (e.g., for billing or technical help). 
- **Data Protection**: This is a custom, first-party feature. It does **not** rely on any third-party scripts (like Intercom or Crisp) and does **not** transmit any institution or student data externally. The messages are sent directly to the DDVS backend via the `POST /institutions/support/messages` endpoint and are visible to platform admins.
