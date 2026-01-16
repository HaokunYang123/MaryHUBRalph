# Tasks: AI-Powered File System with Google Drive Integration

> Based on [prd-ai-file-system-drive-integration.md](./prd-ai-file-system-drive-integration.md)

## Open Questions Resolution

| Question | Decision |
|----------|----------|
| Processing state during AI analysis? | ✅ Yes, show UI loading state |
| Retry strategy for API failures? | ✅ Exponential backoff (3 attempts) |
| Rejected files handling? | ✅ Stay in Unprocessed, flagged as "Rejected" in UI |
| Rate limiting for Drive API? | ✅ Yes, implement basic queue/bottleneck |

---

## Phase 1: Setup & Infrastructure

### Task 1.1: Update Supabase Schema for Categories
**Related:** US-004, US-009, FR-12

Update `supabase/schema.sql` to add category fields and folder cache table.

**Steps:**
1. Add columns to `documents` table:
   - `category_primary` (text) - e.g., "Property Management"
   - `category_location` (text) - e.g., "Tennessee"  
   - `category_type` (text) - e.g., "Repairs"
   - `category_path` (text) - full path string
   - `ai_confidence` (numeric) - AI confidence score
   - `ai_failed` (boolean) - flag if AI analysis failed
2. Create `drive_folder_cache` table:
   - `id` (uuid, primary key)
   - `path` (text, unique) - e.g., "MaryJaneHub/All Files/Property Management/Tennessee"
   - `folder_id` (text) - Google Drive folder ID
   - `parent_path` (text) - parent folder path
   - `created_at` (timestamptz)
3. Add index on `drive_folder_cache.path`

**Verification:**
- [ ] Run migration successfully
- [ ] Verify columns exist with `\d documents`

---

### Task 1.2: Define Category Constants
**Related:** US-002, US-006, FR-5

Create `src/lib/categories.ts` with the folder hierarchy definition.

**Steps:**
1. Define `CATEGORY_HIERARCHY` constant with structure:
   ```ts
   {
     "Property Management": {
       locations: ["Tennessee", "Montana", "Arizona"],
       types: ["Repairs", "Maintenance", "Tenant Payments"],
       subTypes: { "Repairs": ["Invoices"] }
     },
     "Cannabis Dispensary": {
       locations: ["Phoenix Dispensary"],
       types: ["Inventory", "Suppliers", "Compliance"]
     },
     "Payroll": { types: [] },
     "Utilities": { types: [] },
     "General": { types: [] }
   }
   ```
2. Export helper functions:
   - `getPrimaryCategories(): string[]`
   - `getLocationsForCategory(primary: string): string[]`
   - `getTypesForCategory(primary: string, location?: string): string[]`
   - `buildCategoryPath(primary, location?, type?, subType?): string`
   - `getCategoryDisplayLabel(primary, type?): string` - returns "Property Invoice" not path

**Verification:**
- [ ] Typecheck passes
- [ ] Unit test for `buildCategoryPath`

---

### Task 1.3: Create Drive API Rate Limiter
**Related:** FR-12, Open Question #4

Create `src/lib/drive-queue.ts` for rate-limited Drive API calls.

**Steps:**
1. Install `p-queue` or implement simple queue
2. Create `DriveQueue` class with:
   - Concurrency limit (e.g., 5 concurrent requests)
   - Interval limiting (e.g., max 100 requests per 100 seconds)
3. Export singleton instance
4. Wrap all Drive API calls through queue

**Verification:**
- [ ] Typecheck passes
- [ ] Console logs show queued operations

---

### Task 1.4: Create Retry Utility with Exponential Backoff
**Related:** Open Question #2

Create `src/lib/retry.ts` for API retry logic.

**Steps:**
1. Create `withRetry<T>(fn: () => Promise<T>, options?)` function
2. Options: `maxAttempts` (default 3), `baseDelay` (default 1000ms)
3. Implement exponential backoff: delay = baseDelay * 2^attempt
4. Log retry attempts

**Verification:**
- [ ] Typecheck passes
- [ ] Test with intentionally failing function

---

## Phase 2: Google Drive Integration

### Task 2.1: Update Drive Folder Structure Constants
**Related:** US-002, FR-2

Update `src/lib/google-drive.ts` to use new folder structure.

**Steps:**
1. Add constants:
   ```ts
   const ROOT_FOLDER_NAME = "MaryJaneHub";
   const UNPROCESSED_FOLDER = "Unprocessed Files";
   const ALL_FILES_FOLDER = "All Files";
   ```
2. Update `findOrCreatePath` to handle the new structure
3. Ensure paths are relative to MaryJaneHub root

**Verification:**
- [ ] Typecheck passes

---

### Task 2.2: Implement Folder Cache Layer
**Related:** US-009, FR-12

Add caching to `src/lib/google-drive.ts` using Supabase.

**Steps:**
1. Create `getCachedFolderId(path: string): Promise<string | null>`
2. Create `setCachedFolderId(path: string, folderId: string): Promise<void>`
3. Update `findOrCreatePath` to:
   - Check cache first
   - Call Drive API only on cache miss
   - Store result in cache
4. Add cache invalidation if folder not found (deleted externally)

**Verification:**
- [ ] Typecheck passes
- [ ] Second call to same path uses cache (check logs)

---

### Task 2.3: Initialize Full Folder Structure
**Related:** US-002, FR-2

Create `src/lib/drive-setup.ts` for first-time folder initialization.

**Steps:**
1. Create `initializeDriveFolders(): Promise<void>` function
2. Create folder structure from `CATEGORY_HIERARCHY`:
   - MaryJaneHub/
   - MaryJaneHub/Unprocessed Files/
   - MaryJaneHub/All Files/
   - MaryJaneHub/All Files/Property Management/
   - MaryJaneHub/All Files/Property Management/Tennessee/
   - ... (all subfolders)
3. Cache all folder IDs during creation
4. Make function idempotent (skip existing folders)

**Verification:**
- [ ] Typecheck passes
- [ ] Run function, verify folders created in Drive
- [ ] Run again, verify no duplicates

---

### Task 2.4: Add Move File with Auto-Create
**Related:** US-007, FR-9, FR-10

Update `moveFileToFolder` in `src/lib/google-drive.ts`.

**Steps:**
1. Ensure `moveFileToFolder` creates missing folders automatically
2. Use rate limiter for API calls
3. Update folder cache after creating new folders
4. Return success/failure with error details

**Verification:**
- [ ] Typecheck passes
- [ ] Test moving file to non-existent nested path

---

## Phase 3: AI Document Analysis

### Task 3.1: Create Document Categorizer Service
**Related:** US-004, FR-4, FR-5

Create `src/lib/ai/document-categorizer.ts`.

**Steps:**
1. Create `categorizeDocument(fileContent: Buffer, mimeType: string): Promise<CategoryResult>`
2. Use `deepExtractionModel` from `gemini.ts`
3. Build prompt that extracts:
   - Primary category (Property Management, Cannabis Dispensary, etc.)
   - Location/Entity (Tennessee, Montana, Phoenix Dispensary, etc.)
   - Document type (Invoice, Receipt, Contract, etc.)
   - Confidence score (0-1)
4. Parse Gemini response into structured format:
   ```ts
   interface CategoryResult {
     primary: string;
     location: string | null;
     type: string | null;
     subType: string | null;
     confidence: number;
     rawResponse: string;
   }
   ```
5. Validate against `CATEGORY_HIERARCHY`, fallback to "General" if unknown

**Verification:**
- [ ] Typecheck passes
- [ ] Test with sample PDF invoice

---

### Task 3.2: Add Retry Logic to Categorizer
**Related:** Open Question #2

Update `document-categorizer.ts` to use retry utility.

**Steps:**
1. Wrap Gemini API call with `withRetry()`
2. On final failure, return `{ primary: "General", ai_failed: true }`
3. Log failures for debugging

**Verification:**
- [ ] Typecheck passes
- [ ] Simulate API failure, verify fallback to "General"

---

### Task 3.3: Create Gemini Prompt for Document Analysis
**Related:** US-004, FR-4

Define the categorization prompt in `document-categorizer.ts`.

**Steps:**
1. Create detailed prompt that:
   - Lists all valid categories from `CATEGORY_HIERARCHY`
   - Instructs to identify vendor, amount, date if invoice
   - Asks for confidence score
   - Returns JSON format
2. Example prompt structure:
   ```
   Analyze this document and categorize it.
   
   Valid primary categories: Property Management, Cannabis Dispensary, Payroll, Utilities, General
   
   For Property Management, valid locations: Tennessee, Montana, Arizona
   For Property Management, valid types: Repairs, Maintenance, Tenant Payments
   ...
   
   Return JSON: { "primary": "...", "location": "...", "type": "...", "confidence": 0.95 }
   ```

**Verification:**
- [ ] Typecheck passes
- [ ] Test prompt returns valid JSON

---

## Phase 4: Backend API Routes

### Task 4.1: Update Upload Route for New Flow
**Related:** US-003, FR-3

Update `src/app/api/files/upload/route.ts`.

**Steps:**
1. Accept file upload (PDF, JPG, PNG, DOCX, XLSX)
2. Upload to "MaryJaneHub/Unprocessed Files/" via Drive API
3. Create document record in Supabase with status `needs_review`
4. Trigger async AI categorization (don't wait for it)
5. Return immediately with document ID and status "uploading"

**Verification:**
- [ ] Typecheck passes
- [ ] Upload PDF, verify it appears in Unprocessed Files folder
- [ ] Verify Supabase record created

---

### Task 4.2: Create AI Analysis Background Job
**Related:** US-004, FR-4

Create `src/app/api/files/analyze/route.ts`.

**Steps:**
1. Accept document ID
2. Fetch file content from Drive
3. Call `categorizeDocument()`
4. Update Supabase document with category fields
5. Update status to `needs_review` (ready for review queue)
6. Handle errors: set `ai_failed = true`, category = "General"

**Verification:**
- [ ] Typecheck passes
- [ ] Call with document ID, verify category fields populated

---

### Task 4.3: Update Pending Files Route
**Related:** US-005, FR-6

Update `src/app/api/files/pending/route.ts`.

**Steps:**
1. Fetch documents with status `needs_review` OR `rejected`
2. Include category fields in response
3. Add `isRejected` boolean flag for rejected files
4. Sort by created_at (newest first)
5. Return formatted response with display labels (not paths)

**Response shape:**
```ts
{
  id: string;
  filename: string;
  createdAt: string;
  status: 'needs_review' | 'rejected';
  isRejected: boolean;
  category: {
    primary: string;
    location: string | null;
    type: string | null;
    displayLabel: string;      // "Property Invoice"
    displaySubLabel: string;   // "Tennessee - Repairs"
    fullPath: string;          // for confirm action
  };
  aiConfidence: number;
  aiFailed: boolean;
}
```

**Verification:**
- [ ] Typecheck passes
- [ ] API returns proper display labels

---

### Task 4.4: Update Confirm Route
**Related:** US-007, FR-9, FR-10, FR-11

Update `src/app/api/files/confirm/route.ts`.

**Steps:**
1. Accept document ID and optional category override
2. Build target folder path from category fields
3. Move file from Unprocessed to target folder in Drive
4. Create missing folders if needed
5. Update Supabase: status = `processed`, processed_at = now()
6. Return success with new folder path

**Verification:**
- [ ] Typecheck passes
- [ ] Confirm file, verify it moves to correct Drive folder
- [ ] Verify Supabase status updated

---

### Task 4.5: Update Reject Route
**Related:** US-008, FR-11

Update `src/app/api/files/reject/route.ts`.

**Steps:**
1. Accept document ID
2. Keep file in Unprocessed Files folder (no move)
3. Update Supabase: status = `rejected`
4. Return success

**Verification:**
- [ ] Typecheck passes
- [ ] Reject file, verify status in Supabase
- [ ] File still in Unprocessed folder

---

### Task 4.6: Create Category Options Endpoint
**Related:** US-006, FR-8

Create `src/app/api/files/categories/route.ts`.

**Steps:**
1. GET endpoint returns category hierarchy for dropdowns
2. Use `CATEGORY_HIERARCHY` from categories.ts
3. Format for frontend consumption

**Response shape:**
```ts
{
  primaryCategories: string[];
  hierarchy: {
    [primary: string]: {
      locations: string[];
      types: string[];
    }
  }
}
```

**Verification:**
- [ ] Typecheck passes
- [ ] API returns complete hierarchy

---

## Phase 5: Frontend Components

### Task 5.1: Create Processing State Indicator
**Related:** Open Question #1, US-003

Create `src/components/ProcessingIndicator.tsx`.

**Steps:**
1. Show spinner + "Analyzing document..." text
2. Animate between states: "Uploading" → "Analyzing" → "Ready for review"
3. Accept `status` prop to determine current state

**Verification:**
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

---

### Task 5.2: Update ReviewCard Component
**Related:** US-005, US-006, FR-7, FR-8

Update/create `src/components/ReviewCard.tsx`.

**Steps:**
1. Display filename, upload date, thumbnail/preview
2. Show primary category as colored badge (e.g., "Property Invoice")
3. Show subcategory as secondary badge (e.g., "Tennessee - Repairs")
4. Do NOT show file paths
5. Add visual flag for rejected files (e.g., red border, "Rejected" badge)
6. Show AI confidence indicator (optional: low confidence = warning)
7. Add Confirm and Reject buttons

**Verification:**
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill
- [ ] Rejected files visually distinct

---

### Task 5.3: Add Category Override Dropdowns
**Related:** US-006, FR-8

Add dropdowns to `ReviewCard.tsx`.

**Steps:**
1. Fetch category options from `/api/files/categories`
2. Add dropdown for primary category (Property Management, etc.)
3. Add conditional dropdown for location (shows based on primary)
4. Add conditional dropdown for type (shows based on primary + location)
5. Dropdowns update local state immediately
6. Pass overridden category to confirm action

**Verification:**
- [ ] Typecheck passes
- [ ] Verify in browser: changing primary updates location options
- [ ] Verify in browser using dev-browser skill

---

### Task 5.4: Update Files Page with Review Queue
**Related:** US-005, US-007, US-008

Update `src/app/files/page.tsx`.

**Steps:**
1. Fetch pending files from `/api/files/pending`
2. Display as grid/list of ReviewCards
3. Show processing indicator for files being analyzed
4. Handle confirm action: call API, remove from list on success
5. Handle reject action: call API, remove from list on success
6. Add empty state when no files pending
7. Show count of pending files in header

**Verification:**
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill
- [ ] Full flow: upload → analyze → review → confirm

---

### Task 5.5: Update Upload Component
**Related:** US-003

Update upload component on files page.

**Steps:**
1. Accept PDF, JPG, PNG, DOCX, XLSX files
2. Show upload progress indicator
3. On success, show processing state (analyzing)
4. Transition to review queue when analysis complete
5. Support drag-and-drop

**Verification:**
- [ ] Typecheck passes
- [ ] Verify in browser: drag PDF, see upload progress
- [ ] Verify in browser using dev-browser skill

---

## Phase 6: Integration & Polish

### Task 6.1: Wire Up Upload → Analyze → Review Flow
**Related:** All user stories

End-to-end integration.

**Steps:**
1. Upload triggers file save to Drive
2. Upload response triggers analyze API call
3. Frontend polls or uses WebSocket for analysis completion
4. File appears in review queue with category badges
5. Confirm/Reject updates Drive and Supabase

**Verification:**
- [ ] Full happy path works end-to-end
- [ ] Verify in browser using dev-browser skill

---

### Task 6.2: Add Error Handling & Edge Cases
**Related:** All user stories

**Steps:**
1. Handle upload failures gracefully
2. Handle Drive API quota errors (show user message)
3. Handle Gemini API failures (show "Manual categorization needed")
4. Handle network disconnection during operations
5. Add loading states for all async operations

**Verification:**
- [ ] Typecheck passes
- [ ] Simulate failures, verify graceful handling

---

### Task 6.3: Demo Happy Path Verification
**Related:** Demo Scope in PRD

**Steps:**
1. Upload sample PDF invoice
2. Verify AI categorizes as "Property Management > Tennessee > Repairs > Invoices"
3. Verify ReviewCard shows "Property Invoice" with "Tennessee - Repairs" badge
4. Click Confirm
5. Verify file moved to correct Drive folder
6. Verify file disappears from queue
7. Check Drive to confirm folder structure

**Verification:**
- [ ] All demo requirements met
- [ ] Screenshot/recording of full flow

---

## Task Dependency Graph

```
Phase 1 (Setup)
├── 1.1 Schema ──────────────────────────────┐
├── 1.2 Categories ──────────────────────────┤
├── 1.3 Rate Limiter ────────────────────────┤
└── 1.4 Retry Utility ───────────────────────┤
                                             │
Phase 2 (Drive)                              │
├── 2.1 Folder Constants ◄───────────────────┤
├── 2.2 Folder Cache ◄─── 1.1                │
├── 2.3 Initialize Folders ◄─── 1.2, 2.1, 2.2│
└── 2.4 Move with Auto-Create ◄─── 2.2, 1.3  │
                                             │
Phase 3 (AI)                                 │
├── 3.1 Categorizer Service ◄─── 1.2         │
├── 3.2 Add Retry ◄─── 3.1, 1.4              │
└── 3.3 Prompt Design ◄─── 3.1               │
                                             │
Phase 4 (API)                                │
├── 4.1 Upload Route ◄─── 2.1                │
├── 4.2 Analyze Route ◄─── 3.2               │
├── 4.3 Pending Route ◄─── 1.1, 1.2          │
├── 4.4 Confirm Route ◄─── 2.4               │
├── 4.5 Reject Route ◄─── 1.1                │
└── 4.6 Categories Endpoint ◄─── 1.2         │
                                             │
Phase 5 (Frontend)                           │
├── 5.1 Processing Indicator                 │
├── 5.2 ReviewCard ◄─── 4.3                  │
├── 5.3 Category Dropdowns ◄─── 4.6, 5.2     │
├── 5.4 Files Page ◄─── 5.2, 5.3             │
└── 5.5 Upload Component ◄─── 4.1            │
                                             │
Phase 6 (Integration)                        │
├── 6.1 E2E Flow ◄─── All Phase 4 & 5        │
├── 6.2 Error Handling ◄─── 6.1              │
└── 6.3 Demo Verification ◄─── 6.2           │
```

---

## Execution Order (Recommended)

1. **1.1** → **1.2** → **1.3** → **1.4** (parallel where possible)
2. **2.1** → **2.2** → **2.3** → **2.4**
3. **3.1** → **3.2** → **3.3**
4. **4.1** → **4.2** → **4.3** → **4.4** → **4.5** → **4.6**
5. **5.1** → **5.2** → **5.3** → **5.4** → **5.5**
6. **6.1** → **6.2** → **6.3**

Total: ~23 tasks across 6 phases
