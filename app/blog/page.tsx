import ThemeShell from "@/components/theme/ThemeShell";
import BlogPage from "../frontend-pages/blog/page";

export { metadata } from "../frontend-pages/blog/page";

export default function Blog() {
  return (
    <ThemeShell>
      <main className="min-h-screen w-full max-w-full overflow-x-clip bg-background text-foreground transition-colors duration-200">
        <BlogPage />
      </main>
    </ThemeShell>
  );
}