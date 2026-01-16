import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';

// Initialize Supabase Client
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

// Initialize Gemini Embeddings
const embeddings = new GoogleGenerativeAIEmbeddings({
  modelName: "embedding-001",
  apiKey: process.env.GEMINI_API_KEY,
});

/**
 * Semantic Search API for documents
 * Uses Gemini embeddings + Supabase vector search (RAG)
 * 
 * POST /api/files/search
 * Body: { query: string, limit?: number, status?: string, category?: string }
 */
export async function POST(req: NextRequest) {
  try {
    const { query, limit = 5, status, category } = await req.json();

    if (!query || typeof query !== 'string') {
      return NextResponse.json({ error: 'Query is required' }, { status: 400 });
    }

    console.log(`🔍 Searching documents: "${query}"`);

    // 1. Generate embedding for the search query
    const queryVector = await embeddings.embedQuery(query);

    // 2. Build filter object
    const filter: Record<string, string> = {};
    if (status) filter.status = status;
    if (category) filter.category = category;

    // 3. Call Supabase match_documents function
    const { data: results, error } = await supabase.rpc('match_documents', {
      query_embedding: queryVector,
      match_count: limit,
      filter: Object.keys(filter).length > 0 ? filter : {}
    });

    if (error) {
      console.error('Search Error:', error);
      throw new Error(error.message);
    }

    console.log(`✅ Found ${results?.length || 0} matching documents`);

    return NextResponse.json({
      success: true,
      query,
      resultCount: results?.length || 0,
      results: results?.map((doc: {
        id: string;
        drive_id: string;
        category: string;
        metadata: Record<string, unknown>;
        similarity: number;
      }) => ({
        id: doc.id,
        driveId: doc.drive_id,
        category: doc.category,
        metadata: doc.metadata,
        similarity: doc.similarity,
        // Extract key fields for display
        vendorName: (doc.metadata as { data?: { vendorName?: string } })?.data?.vendorName,
        amount: (doc.metadata as { data?: { amount?: number } })?.data?.amount,
        displayLabel: (doc.metadata as { smartCategory?: { displayLabel?: string } })?.smartCategory?.displayLabel,
      })) || []
    });

  } catch (error) {
    console.error("Search API Error:", error);
    const message = error instanceof Error ? error.message : 'Search failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
