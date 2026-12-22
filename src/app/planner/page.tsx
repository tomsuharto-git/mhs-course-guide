import { PlannerWizard } from "@/components/wizard/PlannerWizard";

export const metadata = {
  title: "Planner | MHS Course Guide",
  description: "Plan your 4-year course schedule at Montclair High School with prerequisite-aware selection and graduation tracking.",
};

export default function PlannerPage() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 print:p-0">
      {/* Each step shows its own title */}
      <h1 className="sr-only">Four-year planner</h1>
      <PlannerWizard />
    </div>
  );
}
