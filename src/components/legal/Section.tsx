// A titled section of the privacy policy or the terms. Static text only: no client code.
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20 mb-12">
      <h2 className="text-lg font-[family-name:var(--font-heading)] text-text uppercase tracking-wide mb-4">
        {title}
      </h2>
      {children}
    </section>
  );
}
