import { RagDemo } from "@/features/rag/ui/rag-demo";

export default function Home() {
  return <RagDemo turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined} />;
}
