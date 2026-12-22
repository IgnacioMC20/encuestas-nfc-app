import { FormEditor } from "./form-editor";

export default async function FormEditorPage({ params }: { params: Promise<{ formId: string }> }) {
  const { formId } = await params;
  return <FormEditor formId={formId} />;
}
