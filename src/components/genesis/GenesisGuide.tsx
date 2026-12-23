"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

// The way in to the Genesis import: one quiet line, then a full-screen walkthrough that ends in
// the file picker. Always optional: everything can be entered by hand.

/** The three files parents can get from Genesis. */
export type GenesisSource = 'schedule' | 'history' | 'report-card';

const NAMES: Record<GenesisSource, string> = {
  schedule: "This year's schedule",
  history: 'Past course history',
  'report-card': 'Report card',
};

/** The line that offers it. The first source opens first. */
export function GenesisOffer({
  onFile,
  label,
  sources,
}: {
  onFile: (file: File) => void;
  label: string;
  sources: GenesisSource[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-[15px] text-text-muted">
      Use Genesis?{' '}
      <button type="button" onClick={() => setOpen(true)} className="rounded py-2 font-medium text-mountie-blue hover:underline">
        {label}
      </button>
      {open && <GenesisGuide onFile={onFile} onClose={() => setOpen(false)} sources={sources} />}
    </div>
  );
}

const STEP = 'text-3xl leading-none font-[family-name:var(--font-heading)]';
const LINK = 'py-2 text-[15px] text-mountie-blue text-left hover:underline';

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="border-t border-border pt-5">
      <h3 className={STEP}>{title}</h3>
      {children}
    </li>
  );
}

const B = ({ children }: { children: ReactNode }) => <b className="font-semibold">{children}</b>;

const INTRO: Record<GenesisSource, string> = {
  schedule: "One file fills in this year's courses.",
  history: 'One file fills in every finished high school year.',
  'report-card': 'One file fills in the grades so far, and any courses that are missing.',
};

function GenesisGuide({
  onFile,
  onClose,
  sources,
}: {
  onFile: (file: File) => void;
  onClose: () => void;
  sources: GenesisSource[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [source, setSource] = useState(sources[0]);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onCancel={(e) => {
        // Escape. The file picker's own cancel bubbles up here too, and must not close the guide.
        if (e.target === ref.current) onClose();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-white text-text"
    >
      <div className="mx-auto max-w-2xl px-5 py-8 text-base">
        <button type="button" onClick={onClose} className={LINK}>
          ← Back
        </button>
        <h2 id={title} className="mt-4 text-5xl leading-none font-[family-name:var(--font-heading)]">
          Fill it in from Genesis
        </h2>
        {sources.length > 1 && (
          <div role="group" aria-label="Which file" className="mt-5 flex flex-wrap gap-x-6 border-b border-border">
            {sources.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={s === source}
                onClick={() => setSource(s)}
                className={`-mb-px border-b-2 py-2 text-[15px] ${
                  s === source ? 'border-text font-semibold text-text' : 'border-transparent text-mountie-blue hover:underline'
                }`}
              >
                {NAMES[s]}
              </button>
            ))}
          </div>
        )}
        <p className="mt-4 text-text-muted">{INTRO[source]} You&apos;ll see everything before it&apos;s added.</p>
        <ol className="mt-6 space-y-9">
          {source === 'schedule' && (
            <>
              <Step title="1. Open Summary in Genesis">
                <p className="mt-2">
                  Sign in to the parent portal. If you&apos;re not already on <B>Summary</B>, open the menu and choose it
                  under Student Data.
                </p>
                <Shot name="menu" width={825} height={696} alt="The Genesis menu, with Summary circled under Student Data." small />
              </Step>
              <Step title="2. Open the List schedule">
                <p className="mt-2">
                  Next to Print Schedule, tap <B>List</B>, not Bell.
                </p>
                <Shot name="summary" width={1188} height={455} alt="The Summary page. Next to Print Schedule there are two PDF links, List and Bell. List is circled." />
                <p className="mt-5">A one-page PDF opens. It looks like this:</p>
                <Shot
                  name="schedule"
                  width={1084}
                  height={592}
                  alt="A PDF headed Student Schedule, with a table of periods, courses, semesters, days, rooms and teachers. The student's details are blurred."
                />
              </Step>
            </>
          )}
          {source !== 'schedule' && (
            <>
              <Step title="1. Open Grading in Genesis">
                <p className="mt-2">
                  Sign in to the parent portal, open the menu and choose <B>Grading</B> under Student Data.
                </p>
                <Shot name="menu-grading" width={825} height={825} alt="The Genesis menu, with Grading circled under Student Data." small />
              </Step>
              {source === 'report-card' ? (
              <Step title="2. Open the newest report card">
                <p className="mt-2">
                  Choose <B>Available Report Cards</B>. On a phone it&apos;s at the bottom: swipe the bar to the left.
                </p>
                <Shot name="tabs" width={1188} height={162} alt="The bar at the bottom of Grading, with Available Report Cards circled." />
                <p className="mt-5">
                  Tap the PDF icon next to the newest <B>Report Card</B>, not an Interim Report. You only need the newest
                  one: it has the earlier marking periods too.
                </p>
                <Shot name="report-cards" width={1188} height={456} alt="The list of report cards. The PDF icon next to MP1 Report Card is circled, not the one next to Interim Report 1." />
              </Step>
              ) : (
                <Step title="2. Open Grade History">
                  <p className="mt-2">
                    Choose <B>Grade History</B>. On a phone it&apos;s at the bottom. It lists every finished year.
                  </p>
                  <Shot name="tab-history" width={1188} height={170} alt="The bar at the bottom of Grading, with Grade History circled." />
                </Step>
              )}
            </>
          )}
          {source === 'history' && (
            <Step title="3. Print it to a PDF">
              <p className="mt-2">
                This one is a web page, so it has to be printed to a file. On an iPhone, open your browser&apos;s <B>Share</B>{' '}
                menu and choose <B>Print</B>. In the preview, tap <B>Share</B> again, then <B>Save to Files</B>.
              </p>
              <Shot name="save-to-files" width={1078} height={270} alt="The iPhone Share menu, with Save to Files circled." />
              <p className="mt-4">
                On a computer or an Android phone, choose <B>Print</B>, then <B>Save as PDF</B>.
              </p>
            </Step>
          )}
          {source !== 'history' && (
          <Step title="3. Save the PDF">
            <p className="mt-2">
              On an iPhone, open your browser&apos;s <B>Share</B> menu and choose <B>Save to Files</B>. If you don&apos;t see
              it, tap View More or scroll down.
            </p>
            <Shot name="save-to-files" width={1078} height={270} alt="The iPhone Share menu, with Save to Files circled." />
            <p className="mt-4">On a computer or an Android phone, download it.</p>
          </Step>
          )}
          <Step title="4. Choose the file">
            <p className="mt-2 mb-4">
              Come back to this page and choose the PDF you saved.
              {source !== 'history' && <> Genesis may have named it &ldquo;parents&rdquo;.</>}
            </p>
            <FileLink
              onFile={(file) => {
                onClose();
                onFile(file);
              }}
              label="Choose the PDF"
              solid
            />
            <p className="mt-3 text-[13px] text-text-muted">It&apos;s read on your device and never uploaded.</p>
          </Step>
        </ol>
        <p className="mt-9 border-t border-border pt-5 text-[15px] text-text-muted">
          Can&apos;t find it?{' '}
          <button type="button" onClick={onClose} className={LINK}>
            Enter it by hand
          </button>
        </p>
      </div>
    </dialog>
  );
}

/** A Genesis or iPhone screen. Personal details are painted over in the files themselves. */
function Shot({ name, width, height, alt, small = false }: { name: string; width: number; height: number; alt: string; small?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small, already compressed pictures
    <img
      src={`/genesis/${name}.webp`}
      width={width}
      height={height}
      alt={alt}
      className={`mt-4 h-auto w-full border border-border ${small ? 'max-w-xs' : ''}`}
    />
  );
}

export function FileLink({ onFile, label, solid = false }: { onFile: (file: File) => void; label: string; solid?: boolean }) {
  return (
    <label
      className={`relative inline-block cursor-pointer text-[15px] font-medium focus-within:ring-2 focus-within:ring-mountie-blue/40 ${
        solid
          ? 'rounded-lg bg-mountie-blue px-5 py-2.5 text-white hover:bg-mountie-dark'
          : 'rounded py-2 text-mountie-blue hover:underline'
      }`}
    >
      {label}
      <input
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared so the same file can be chosen again.
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
