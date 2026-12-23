"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

// The way in to the Genesis import: a step for each file, saying why we ask for it, then a
// full-screen walkthrough that ends in the file picker. Always optional: everything can be
// entered by hand.

/** The two pages we ask for, each with its own step: finished years, and this year. */
export type GenesisFile = 'history' | 'gradebook';

/** One step: what it's for, why we ask, and the way in to its walkthrough. */
export function GenesisStep({
  number,
  file,
  title,
  why,
  done,
  onFile,
}: {
  number?: number;
  file: GenesisFile;
  title: string;
  why: string;
  /** What was added, once it has been. */
  done?: string | null;
  onFile: (file: File) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="border-t border-border py-4">
      <h3 className="text-2xl leading-none font-[family-name:var(--font-heading)]">
        {number !== undefined && `${number}. `}
        {title}
      </h3>
      <p className="mt-1.5 max-w-xl text-[15px] text-text-muted">{why}</p>
      {done && (
        <p role="status" className="mt-1.5 text-[15px] font-medium text-green-800">
          {done}
        </p>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-0.5 py-2 text-left text-[15px] font-semibold text-mountie-blue hover:underline"
      >
        {done ? `Add ${GUIDES[file].name} again` : `Add ${GUIDES[file].name} from Genesis`}
      </button>
      {open && <GenesisGuide file={file} why={why} onFile={onFile} onClose={() => setOpen(false)} />}
    </section>
  );
}

const STEP = 'text-3xl leading-none font-[family-name:var(--font-heading)]';
const LINK = 'py-2 text-[15px] text-mountie-blue text-left hover:underline';

const B = ({ children }: { children: ReactNode }) => <b className="font-semibold">{children}</b>;

const SAVE_SHOT = <Shot name="save-to-files" width={1078} height={270} alt="The iPhone Share menu, with Save to Files circled." />;

interface GuideStep {
  title: string;
  body: ReactNode;
}

const PRINT: GuideStep = {
  title: 'Print it to a PDF',
  body: (
    <>
      <p className="mt-2">
        This is a web page, so it has to be printed to a file. On an iPhone, open your browser&apos;s <B>Share</B> menu and
        choose <B>Print</B>. In the preview, tap <B>Share</B> again, then <B>Save to Files</B>.
      </p>
      {SAVE_SHOT}
      <p className="mt-4">
        On a computer or an Android phone, choose <B>Print</B>, then <B>Save as PDF</B>.
      </p>
    </>
  ),
};

const HISTORY: GuideStep[] = [
  {
    title: 'Open Grading in Genesis',
    body: (
      <>
        <p className="mt-2">
          Sign in to the parent portal, open the menu and choose <B>Grading</B>, not Gradebook.
        </p>
        <Shot name="menu-grading" width={825} height={825} alt="The Genesis menu, with Grading circled under Student Data." small />
      </>
    ),
  },
  {
    title: 'Open Grade History',
    body: (
      <>
        <p className="mt-2">
          Choose <B>Grade History</B>. On a phone it&apos;s at the bottom. It lists every finished year.
        </p>
        <Shot name="tab-history" width={1188} height={170} alt="The bar at the bottom of Grading, with Grade History circled." />
      </>
    ),
  },
  PRINT,
];

const GRADEBOOK: GuideStep[] = [
  {
    title: 'Open Gradebook in Genesis',
    body: (
      <>
        <p className="mt-2">
          Sign in to the parent portal, open the menu and choose <B>Gradebook</B>, not Grading. It&apos;s a little lower in the
          list.
        </p>
        <Shot name="menu-gradebook" width={825} height={1160} alt="The Genesis menu, with Gradebook circled under Student Data." small />
      </>
    ),
  },
  {
    title: 'Check that it says Grade Summary',
    body: (
      <>
        <p className="mt-2">
          It opens on <B>Grade Summary</B>. On a phone that&apos;s at the bottom.
        </p>
        <Shot name="tab-grade-summary" width={1188} height={193} alt="The bar at the bottom of Gradebook, with Grade Summary circled." />
        <p className="mt-5">Each course has its own colored box, like these:</p>
        <Shot
          name="grade-summary"
          width={1188}
          height={932}
          alt="Two courses in colored boxes, each with columns for the four marking periods and a final grade. Names and grades are blurred."
        />
      </>
    ),
  },
  PRINT,
];

const GUIDES: Record<GenesisFile, { name: string; title: string; steps: GuideStep[]; byHand: string }> = {
  history: { name: 'course history', title: 'Add course history', steps: HISTORY, byHand: 'Pick the courses by hand' },
  gradebook: { name: 'the Grade Summary', title: 'Add the Grade Summary', steps: GRADEBOOK, byHand: 'Enter it by hand' },
};

function GenesisGuide({
  file,
  why,
  onFile,
  onClose,
}: {
  file: GenesisFile;
  why: string;
  onFile: (file: File) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const guide = GUIDES[file];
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
          {guide.title}
        </h2>
        <p className="mt-3 text-text-muted">{why} You&apos;ll see everything before it&apos;s added.</p>
        <ol className="mt-8 space-y-9">
          {guide.steps.map((step, i) => (
            <Step key={step.title} title={`${i + 1}. ${step.title}`}>
              {step.body}
            </Step>
          ))}
          <Step title={`${guide.steps.length + 1}. Choose the file`}>
            <p className="mt-2 mb-4">Come back to this page and choose the PDF you saved.</p>
            <FileLink
              onFile={(chosen) => {
                onClose();
                onFile(chosen);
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
            {guide.byHand}
          </button>
        </p>
      </div>
    </dialog>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="border-t border-border pt-5">
      <h3 className={STEP}>{title}</h3>
      {children}
    </li>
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
