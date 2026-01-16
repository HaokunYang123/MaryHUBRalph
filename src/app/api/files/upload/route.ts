import { NextRequest, NextResponse } from 'next/server';
import { analyzeUploadedFile } from '@/lib/ai/secretary';
import { uploadFileToDrive, FOLDERS } from '@/lib/google-drive';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';
import { RecursiveCharacterTextSplitter } from 'langchain/text_splitter';

// Initialize Supabase Client
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

// Initialize Gemini Embeddings
const embeddings = new GoogleGenerativeAIEmbeddings({
  modelName: "embedding-001",
  apiKey: process.env.GEMINI_API_KEY,
});

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    console.log(`📥 Receiving file: ${file.name} (${file.type})`);

    // 1. Upload to "Unprocessed Files" folder in Google Drive
    const driveId = await uploadFileToDrive(file, FOLDERS.UNPROCESSED);

    if (!driveId) {
      throw new Error("Drive upload failed");
    }

    // 2. Get file buffer for analysis
    const buffer = Buffer.from(await file.arrayBuffer());

    // 3. TWO-TIER AI Analysis with Gemini Vision + Smart Categorization
    // Tier 1: Fast classification, Tier 2: Deep extraction for actionable docs
    const analysisResult = await analyzeUploadedFile(driveId, buffer, file.type, 'web');

    // 4. Generate embeddings for RAG search (if we have text content)
    let embeddingVector: number[] | null = null;
    try {
      // Extract text for embedding (use summary + vendor + description)
      const textForEmbedding = [
        analysisResult.metadata?.summary || '',
        analysisResult.metadata?.data?.vendorName || '',
        analysisResult.metadata?.data?.description || '',
        analysisResult.category || ''
      ].filter(Boolean).join(' ');

      if (textForEmbedding.trim()) {
        // For longer documents, split and embed
        const splitter = new RecursiveCharacterTextSplitter({
          chunkSize: 1000,
          chunkOverlap: 200,
        });
        const chunks = await splitter.splitText(textForEmbedding);
        
        // Embed the first chunk (primary content)
        const vectors = await embeddings.embedDocuments([chunks[0] || textForEmbedding]);
        embeddingVector = vectors[0];
        
        // Update document with embedding
        if (embeddingVector && analysisResult.id) {
          await supabase
            .from('documents')
            .update({ embedding: embeddingVector })
            .eq('id', analysisResult.id);
          console.log(`✅ Added embedding for document ${analysisResult.id}`);
        }
      }
    } catch (embedError) {
      console.error('Embedding generation failed (non-critical):', embedError);
      // Non-critical - document is still saved, just without embedding
    }

    return NextResponse.json({
      ...analysisResult,
      hasEmbedding: !!embeddingVector,
      message: `Successfully processed ${file.name}`
    });

  } catch (error) {
    console.error("API Error:", error);
    const message = error instanceof Error ? error.message : 'Upload failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
