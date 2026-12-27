"use client";
/** A select that submits its GET form as soon as it changes (the form still works without JavaScript). */
export function AutoSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
