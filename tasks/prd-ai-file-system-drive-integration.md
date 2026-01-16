# PRD: AI-Powered File System with Google Drive Integration

## Introduction

Build a demo of an intelligent file management system where users upload documents through the website, AI analyzes and categorizes them, and files are automatically organized into a structured Google Drive folder hierarchy. The system follows a "Trust but Verify" workflow where files go to a review queue before being moved to their final destination.

## Goals

- Enable file uploads that automatically sync to Google Drive "Unprocessed Files" folder
- Use Gemini AI to analyze documents and determine appropriate categorization
- Display pending files in a review queue with simple, readable category badges
- Allow users to confirm (move to categorized folder) or reject (keep in Unprocessed) files
- Allow users to override AI-suggested categories before confirming
- Automatically create missing folder structures in Google Drive as needed
- Support PDF, images, and common document formats (Word, Excel)

## User Stories

### US-001: Google OAuth Integration
**Description:** As a user, I want to connect my Google Drive account so the system can manage files on my behalf.

**Acceptance Criteria:**
- [ ] OAuth flow initiates from settings or first upload attempt
- [ ] User grants Drive file access permissions
- [ ] Access token stored securely in Supabase
- [ ] Token refresh handled automatically
- [ ] Typecheck passes

### US-002: Initialize Drive Folder Structure
**Description:** As a system, I need to create the base folder structure in Google Drive when a user first connects.

**Acceptance Criteria:**
- [ ] Creates "MaryJaneHub/" root folder if not exists
- [ ] Creates "Unprocessed Files/" subfolder
- [ ] Creates "All Files/" subfolder with category folders (Property Management, Cannabis Dispensary, Payroll, Utilities, General)
- [ ] Creates location subfolders under Property Management (Tennessee, Montana, Arizona)
- [ ] Creates type subfolders (Repairs/Invoices, Maintenance, Tenant Payments)
- [ ] Folder IDs cached in Supabase to avoid repeated API calls
- [ ] Typecheck passes

### US-003: Upload File to Unprocessed Folder
**Description:** As a user, I want to upload a file on the /files page so it goes to my Google Drive for processing.

**Acceptance Criteria:**
- [ ] File upload UI on /files page accepts PDF, JPG, PNG, Word, Excel
- [ ] File uploads directly to "MaryJaneHub/Unprocessed Files/" in Google Drive
- [ ] Upload progress indicator shown
- [ ] File record created in Supabase documents table with status "pending"
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-004: AI Document Analysis
**Description:** As a system, I want to analyze uploaded documents with Gemini AI to determine their category.

**Acceptance Criteria:**
- [ ] Gemini analyzes document content after upload
- [ ] Extracts: primary category, location/entity, document type
- [ ] Returns structured categorization (e.g., "Property Management > Tennessee > Repairs > Invoices")
- [ ] Stores AI-determined category in Supabase documents table
- [ ] Handles analysis failures gracefully (marks as "General" with flag)
- [ ] Typecheck passes

### US-005: Display Review Queue
**Description:** As a user, I want to see pending files in a review queue so I can verify AI categorization.

**Acceptance Criteria:**
- [ ] Review queue shows all files with status "pending"
- [ ] Each ReviewCard displays: filename, upload date, file preview/thumbnail
- [ ] Primary category shown as simple badge (e.g., "Property Invoice" NOT full path)
- [ ] Subcategory shown as secondary badge (e.g., "Tennessee - Repairs")
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-006: Category Override Dropdown
**Description:** As a user, I want to change the AI-suggested category before confirming so I can correct mistakes.

**Acceptance Criteria:**
- [ ] Dropdown on ReviewCard to select different primary category
- [ ] Secondary dropdown for location/entity based on primary selection
- [ ] Third dropdown for document type based on location selection
- [ ] Selections update the displayed badges immediately
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-007: Confirm File Categorization
**Description:** As a user, I want to confirm a file's category so it moves to the correct folder in Google Drive.

**Acceptance Criteria:**
- [ ] "Confirm" button on ReviewCard
- [ ] File moves from "Unprocessed Files" to target folder in "All Files"
- [ ] If target folder doesn't exist, create it automatically
- [ ] Document status updated to "processed" in Supabase
- [ ] File removed from review queue UI
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-008: Reject File
**Description:** As a user, I want to reject a file so it stays in Unprocessed for manual handling later.

**Acceptance Criteria:**
- [ ] "Reject" button on ReviewCard
- [ ] File remains in "Unprocessed Files" folder in Google Drive
- [ ] Document status updated to "rejected" in Supabase
- [ ] File removed from review queue UI
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-009: Cache Folder IDs
**Description:** As a system, I need to cache Google Drive folder IDs to avoid repeated API lookups.

**Acceptance Criteria:**
- [ ] Folder ID mapping stored in Supabase (path → folder_id)
- [ ] Lookup checks cache before calling Drive API
- [ ] Cache invalidated if folder not found (deleted externally)
- [ ] Typecheck passes

## Functional Requirements

- FR-1: Implement Google OAuth 2.0 flow for Drive access with appropriate scopes
- FR-2: Create folder structure initialization that runs on first connection
- FR-3: Upload files to "Unprocessed Files" folder via Google Drive API
- FR-4: Call Gemini API with document content for categorization analysis
- FR-5: Parse Gemini response into structured category path (primary/location/type)
- FR-6: Display review queue with files filtered by "pending" status
- FR-7: Show simple category badges on ReviewCard (not file paths)
- FR-8: Provide category override dropdowns with hierarchical options
- FR-9: Move files between Drive folders on confirm action
- FR-10: Create missing folders automatically during file move
- FR-11: Update document status in Supabase on confirm/reject
- FR-12: Cache folder IDs in Supabase to minimize Drive API calls

## Non-Goals

- No batch operations (confirm/reject multiple files at once)
- No drag-and-drop folder reorganization
- No file editing or annotation
- No search functionality within Drive
- No sharing or permissions management
- No mobile-specific UI optimizations
- No offline support
- No undo for confirm/reject actions

## Design Considerations

- ReviewCard should show clean, readable category badges:
  - Primary badge: "Property Invoice", "Dispensary Supplier", "Payroll", etc.
  - Secondary badge: "Tennessee - Repairs", "Phoenix - Inventory", etc.
- Avoid showing raw file paths like "Drive/Invoices/General"
- Use existing UI components where possible
- Upload area should support drag-and-drop

## Technical Considerations

- Use existing Google Drive API integration if available
- Use Gemini API for document analysis (vision capabilities for images/PDFs)
- Store in Supabase `documents` table:
  - file_id (Drive file ID)
  - filename
  - status: 'pending' | 'processed' | 'rejected'
  - category_path (full path string)
  - category_primary, category_location, category_type (parsed fields)
  - drive_folder_id (destination folder)
  - created_at, updated_at
- Folder ID cache table in Supabase:
  - path (unique)
  - folder_id
  - parent_folder_id
  - created_at

## Success Metrics

- File upload to review queue completes in under 10 seconds
- AI categorization accuracy > 80% for common document types
- Confirm action moves file to correct folder within 3 seconds
- Zero files lost during the upload → confirm flow

## Open Questions

- Should we show a "processing" state while AI analyzes the document?
- What's the retry strategy if Gemini API fails?
- Should rejected files have a separate view or just stay hidden from main queue?
- Do we need rate limiting for Drive API calls?
