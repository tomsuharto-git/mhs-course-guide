"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  addChild,
  childErrorMessage,
  childPhotoUrl,
  removeChildPhoto,
  setChildPhoto,
  updateChild,
  type Child,
} from "@/lib/accounts/children";
import { PhotoError, resizeToSquareJpeg } from "@/lib/photo";
import {
  classOfForGrade,
  gradeChoiceFor,
  GRADES,
  preMhsClassYears,
  type Grade,
  type GradeChoice,
} from "@/lib/school-year";

type Props = {
  today: Date;
  child?: Child;
  /** The family has no children yet: say "Add your first child". */
  first?: boolean;
  onSaved: (child: Child, notice?: string) => void;
  onCancel: () => void;
  /** Show the optional photo picker (default true). The plan import step leaves it out. */
  withPhoto?: boolean;
  /** Creates the new child in place of addChild (e.g. with a plan's courses). */
  create?: (input: { displayName: string; classOf: number }) => Promise<Child>;
  /** Copy for a failed save; defaults to childErrorMessage. */
  errorMessage?: (err: unknown) => string;
  /** Heading in place of "Add a child". */
  title?: string;
};

type Option = Grade | "pre";
const OPTIONS: Option[] = [...GRADES, "pre"];

// Add or edit one child: name, grade (stored as class year) and an optional photo.
export function ChildForm({
  today,
  child,
  first = false,
  onSaved,
  onCancel,
  withPhoto = true,
  create = addChild,
  errorMessage = childErrorMessage,
  title,
}: Props) {
  const editing = Boolean(child);
  const ids = useId();
  const preYears = preMhsClassYears(today);

  const [name, setName] = useState(child?.display_name ?? "");
  const [choice, setChoice] = useState<GradeChoice | null>(
    child ? gradeChoiceFor(child.class_of, today) : null,
  );
  const [preYear, setPreYear] = useState<number>(
    choice?.kind === "pre" ? choice.classOf : preYears[0],
  );

  // Photo: a newly picked file (with its square preview), or removal of the saved one.
  // The resized JPEG is what gets uploaded, so the photo is decoded only once.
  const [photoJpeg, setPhotoJpeg] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [savedPhotoUrl, setSavedPhotoUrl] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [checkingPhoto, setCheckingPhoto] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!child?.photo_path) return;
    let active = true;
    childPhotoUrl(child).then((url) => {
      if (active) setSavedPhotoUrl(url);
    });
    return () => {
      active = false;
    };
  }, [child]);

  // Free the preview's object URL when it's replaced or the form closes.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const selected: Option | null =
    choice?.kind === "grade" ? choice.grade : choice?.kind === "pre" ? "pre" : null;

  const select = (opt: Option) => {
    setChoice(opt === "pre" ? { kind: "pre", classOf: preYear } : { kind: "grade", grade: opt });
  };

  const onRadioKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (index + delta + OPTIONS.length) % OPTIONS.length;
    select(OPTIONS[next]);
    radioRefs.current[next]?.focus();
  };

  const onPickPhoto = async (file: File | undefined) => {
    setPhotoError(null);
    if (!file) return;
    setCheckingPhoto(true);
    try {
      // Resize now so a bad file is caught at once and the preview shows the real crop.
      const jpeg = await resizeToSquareJpeg(file);
      setPhotoJpeg(jpeg);
      setPreviewUrl(URL.createObjectURL(jpeg));
      setRemovePhoto(false);
    } catch (err) {
      setPhotoError(err instanceof PhotoError ? err.message : "That file isn't a photo we can read.");
    } finally {
      setCheckingPhoto(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const clearPhoto = () => {
    setPhotoJpeg(null);
    setPreviewUrl(null);
    setPhotoError(null);
    if (savedPhotoUrl) setRemovePhoto(true);
  };

  const classOf = (): number | null => {
    if (!choice) return null;
    if (choice.kind === "grade") return classOfForGrade(choice.grade, today);
    return choice.classOf;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Add a name or nickname.");
      nameRef.current?.focus();
      return;
    }
    const year = classOf();
    if (year === null) {
      setError("Choose a grade.");
      radioRefs.current[0]?.focus();
      return;
    }

    setSaving(true);
    let saved: Child;
    try {
      if (child) {
        const changed = trimmed !== child.display_name || year !== child.class_of;
        saved = changed ? await updateChild(child.id, { displayName: trimmed, classOf: year }) : child;
      } else {
        saved = await create({ displayName: trimmed, classOf: year });
      }
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
      return;
    }

    // The profile is saved. A photo failure from here is reported but doesn't undo it.
    try {
      if (photoJpeg) saved = await setChildPhoto(saved, photoJpeg);
      else if (removePhoto && saved.photo_path) saved = await removeChildPhoto(saved);
    } catch (err) {
      const reason = err instanceof PhotoError ? err.message : "The photo didn't save.";
      onSaved(saved, `Saved ${saved.display_name}. ${reason} Try again from Edit.`);
      return;
    }
    onSaved(saved);
  };

  const shownPhoto = previewUrl ?? (removePhoto ? null : savedPhotoUrl);
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  const legendId = `${ids}-grade`;
  const nameId = `${ids}-name`;
  const yearId = `${ids}-year`;
  const photoId = `${ids}-photo`;
  const errorId = `${ids}-error`;

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-describedby={error ? errorId : undefined}
      className="bg-white border border-border rounded-lg p-5 sm:p-6"
    >
      <h2 className="text-xl font-[family-name:var(--font-heading)] text-text mb-5">
        {editing ? `Edit ${child!.display_name}` : title ?? (first ? "Add your first child" : "Add a child")}
      </h2>

      <label htmlFor={nameId} className="block text-[15px] font-medium text-text">
        Name or nickname — only your family sees it
      </label>
      <input
        ref={nameRef}
        id={nameId}
        type="text"
        required
        maxLength={40}
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="mt-1.5 w-full max-w-sm px-3 py-2 rounded-lg border border-border bg-white text-[15px] focus:outline-2 focus:outline-mountie-blue"
      />

      <p id={legendId} className="mt-6 text-[15px] font-medium text-text">
        What grade are they in?
      </p>
      <div role="radiogroup" aria-labelledby={legendId} className="mt-2 flex flex-wrap gap-2">
        {OPTIONS.map((opt, i) => {
          const checked = selected === opt;
          // Roving tab stop: the checked option, or the first when none is.
          const tabbable = checked || (selected === null && i === 0);
          return (
            <button
              key={opt}
              ref={(el) => {
                radioRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={tabbable ? 0 : -1}
              onClick={() => select(opt)}
              onKeyDown={(e) => onRadioKey(e, i)}
              className={`min-w-[4.5rem] px-3 py-2 rounded-lg border text-center transition-colors ${
                checked
                  ? "border-mountie-blue bg-mountie-blue text-white"
                  : "border-border bg-white text-text hover:bg-warm-gray"
              }`}
            >
              {opt === "pre" ? (
                <span className="block text-[15px] font-medium leading-10">Not yet at MHS</span>
              ) : (
                <>
                  <span className="block text-lg font-semibold leading-6">{opt}</span>
                  <span className={`block text-[13px] ${checked ? "text-white/80" : "text-text-muted"}`}>
                    Class of {classOfForGrade(opt, today)}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>
      {choice?.kind === "other" && (
        <p className="mt-2 text-[13px] text-text-muted">
          Currently Class of {choice.classOf}. Pick a grade to change it.
        </p>
      )}

      {choice?.kind === "pre" && (
        <div className="mt-3">
          <label htmlFor={yearId} className="block text-[15px] font-medium text-text">
            Class of
          </label>
          <select
            id={yearId}
            value={preYear}
            onChange={(e) => {
              const y = Number(e.target.value);
              setPreYear(y);
              setChoice({ kind: "pre", classOf: y });
            }}
            className="mt-1.5 px-3 py-2 rounded-lg border border-border bg-white text-[15px]"
          >
            {preYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      )}

      {withPhoto && (
        <div className="mt-6 flex items-center gap-4">
          <span className="w-16 h-16 shrink-0 rounded-full overflow-hidden border border-border bg-warm-gray flex items-center justify-center">
            {shownPhoto ? (
              // Signed or blob URL; next/image can't optimise either.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shownPhoto} alt="" className="w-full h-full object-cover" />
            ) : (
              <span aria-hidden className="text-2xl font-[family-name:var(--font-heading)] text-mountie-blue">
                {initial}
              </span>
            )}
          </span>
          <div className="text-[15px]">
            <input
              ref={fileRef}
              id={photoId}
              type="file"
              accept="image/*"
              disabled={checkingPhoto}
              className="peer sr-only"
              aria-describedby={photoError ? `${photoId}-error` : undefined}
              onChange={(e) => onPickPhoto(e.target.files?.[0])}
            />
            <label
              htmlFor={photoId}
              className="inline-block cursor-pointer px-3 py-1.5 rounded-lg border border-border bg-white font-medium text-text hover:bg-warm-gray peer-focus-visible:outline-2 peer-focus-visible:outline-mountie-blue peer-disabled:opacity-60 peer-disabled:cursor-wait"
            >
              {checkingPhoto ? "Reading photo…" : shownPhoto ? "Change photo" : "Add a photo (optional)"}
            </label>
            {shownPhoto && (
              <button
                type="button"
                onClick={clearPhoto}
                className="ml-2 px-2 py-1.5 rounded-lg text-text-muted hover:text-text hover:bg-warm-gray"
              >
                Remove photo
              </button>
            )}
            {photoError && (
              <p id={`${photoId}-error`} role="alert" className="mt-1.5 text-red-700">
                {photoError}
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <p id={errorId} role="alert" className="mt-5 text-[15px] text-red-700">
          {error}
        </p>
      )}

      <div className="mt-6 flex gap-2">
        <button
          type="submit"
          disabled={saving || checkingPhoto}
          className="px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark disabled:opacity-60 transition-colors"
        >
          {saving ? "Saving…" : editing ? "Save changes" : "Add child"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="px-4 py-2 rounded-lg text-[15px] font-medium text-text-muted hover:bg-warm-gray"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
