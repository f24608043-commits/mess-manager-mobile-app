"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Planner from "@/components/meals/Planner";
import Recipes from "@/components/meals/Recipes";
import PrepareMeal from "@/components/meals/Prepare";
import MealHistory from "@/components/meals/History";

type Tab = "planner" | "recipes" | "prepare" | "history";
const TABS: { id: Tab; label: string }[] = [
  { id: "planner", label: "Meal Planner" },
  { id: "recipes", label: "Recipes" },
  { id: "prepare", label: "Prepare Meal" },
  { id: "history", label: "History" },
];

function MealsInner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "planner");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-emerald-950">Meals</h1>
        <p className="text-sm text-emerald-900/50">Plan, cook and track mess meals</p>
      </div>
      <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white border border-emerald-900/10 p-1.5 w-fit">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
              tab === t.id ? "bg-emerald-700 text-white shadow-sm" : "text-emerald-900/60 hover:text-emerald-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "planner" && <Planner />}
      {tab === "recipes" && <Recipes />}
      {tab === "prepare" && <PrepareMeal />}
      {tab === "history" && <MealHistory />}
    </div>
  );
}

export default function MealsPage() {
  return (
    <Suspense fallback={<div className="text-emerald-900/50">Loading…</div>}>
      <MealsInner />
    </Suspense>
  );
}
