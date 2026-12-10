'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import {
  Section,
  SectionFirstRun,
  SectionFooter,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { RecordList } from '@propertypro/ui/components/shared/record-row';
import { AlertBanner } from '@/components/shared/alert-banner';
import { PageHeader } from '@/components/shared/page-header';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  useCreateFaq,
  useDeleteFaq,
  useUpdateFaq,
  type ManageFaqItem,
} from '@/hooks/use-faq-manage';
import { failureMessage } from '@/lib/api/failure-message';

interface HelpFaqManageClientProps {
  communityId: number;
  initialFaqs: ManageFaqItem[];
}

/**
 * Manage FAQs on the list template: the community's FAQs as rows, each with
 * Edit and Delete, and one form section (add or edit) that opens above them.
 * The header's Add FAQ is the page's filled primary; Save is the form's.
 */
export function HelpFaqManageClient({ communityId, initialFaqs }: HelpFaqManageClientProps) {
  const [faqs, setFaqs] = useState(initialFaqs);
  // null = form closed; 'new' = adding; a number = editing that FAQ.
  const [formFor, setFormFor] = useState<'new' | number | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ManageFaqItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const addButtonRef = useRef<HTMLButtonElement>(null);
  const questionRef = useRef<HTMLInputElement>(null);
  // Where focus goes when the form or dialog closes: an Edit button id, or the Add button.
  const returnTo = useRef<number | 'add'>('add');

  const updateFaq = useUpdateFaq(communityId);
  const createFaq = useCreateFaq(communityId);
  const deleteFaq = useDeleteFaq(communityId);

  const editingFaq = typeof formFor === 'number' ? (faqs.find((f) => f.id === formFor) ?? null) : null;

  useEffect(() => {
    if (formFor !== null) questionRef.current?.focus();
  }, [formFor]);

  function focusReturn() {
    // After the DOM settles: the closed form's row is still in the list.
    requestAnimationFrame(() => {
      const target = returnTo.current;
      const el =
        target === 'add'
          ? addButtonRef.current
          : document.querySelector<HTMLElement>(`[data-faq-edit="${target}"]`);
      (el ?? addButtonRef.current)?.focus();
    });
  }

  function closeForm() {
    setFormFor(null);
    setQuestion('');
    setAnswer('');
    setSaveError(null);
    focusReturn();
  }

  function openAdd() {
    returnTo.current = 'add';
    setSaveError(null);
    setQuestion('');
    setAnswer('');
    setFormFor('new');
    questionRef.current?.focus();
  }

  function openEdit(faq: ManageFaqItem) {
    returnTo.current = faq.id;
    setSaveError(null);
    setQuestion(faq.question);
    setAnswer(faq.answer);
    setFormFor(faq.id);
    questionRef.current?.focus();
  }

  async function handleSave() {
    if (!question.trim() || !answer.trim()) return;
    const nextQuestion = question.trim();
    const nextAnswer = answer.trim();
    setSaving(true);
    setSaveError(null);
    try {
      if (editingFaq) {
        await updateFaq.mutateAsync({ id: editingFaq.id, question: nextQuestion, answer: nextAnswer });
        setFaqs((current) =>
          current.map((faq) =>
            faq.id === editingFaq.id ? { ...faq, question: nextQuestion, answer: nextAnswer } : faq,
          ),
        );
        toast.success('FAQ updated.');
      } else {
        const created = await createFaq.mutateAsync({ question: nextQuestion, answer: nextAnswer });
        setFaqs((current) => [...current, created].sort((a, b) => a.sortOrder - b.sortOrder));
        toast.success('FAQ added.');
      }
      closeForm();
    } catch (error) {
      setSaveError(failureMessage(error, 'We couldn’t save this FAQ. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteFaq.mutateAsync(deleteTarget.id);
      setFaqs((current) => current.filter((faq) => faq.id !== deleteTarget.id));
      if (formFor === deleteTarget.id) closeForm();
      toast.success('FAQ removed.');
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(failureMessage(error, 'We couldn’t delete this FAQ. Please try again.'));
    } finally {
      setDeleting(false);
    }
  }

  const formOpen = formFor !== null;

  return (
    <PageLayout
      template="list"
      header={
        <PageHeader
          title="Manage FAQs"
          description="Review and update the quick-answer help content shown to this community."
          actions={
            <Button ref={addButtonRef} onClick={openAdd}>
              Add FAQ
            </Button>
          }
        />
      }
    >
      {formOpen ? (
        <Section aria-labelledby="faq-form-title">
          <SectionHeader
            id="faq-form-title"
            title={editingFaq ? 'Edit FAQ' : 'Add FAQ'}
            description="Use short, task-focused answers that help residents and staff move quickly."
          />
          <div className="space-y-4 px-4 py-4">
            {saveError ? (
              <AlertBanner status="danger" title="Couldn’t save" description={saveError} />
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="faq-question">Question</Label>
              <Input
                id="faq-question"
                ref={questionRef}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="faq-answer">Answer</Label>
              <Textarea
                id="faq-answer"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                rows={8}
              />
            </div>
          </div>
          <SectionFooter>
            <Button variant="outline" disabled={saving} onClick={closeForm}>
              Cancel
            </Button>
            <Button
              disabled={saving || !question.trim() || !answer.trim()}
              onClick={() => {
                void handleSave();
              }}
            >
              {saving ? 'Saving…' : editingFaq ? 'Save changes' : 'Add FAQ'}
            </Button>
          </SectionFooter>
        </Section>
      ) : null}

      <Section>
        <SectionHeader title="FAQs" />
        {faqs.length === 0 ? (
          <SectionFirstRun
            title="No FAQs yet"
            description="Add the questions residents and staff ask most, with short answers."
            action={
              <Button variant="outline" onClick={openAdd}>
                Add FAQ
              </Button>
            }
          />
        ) : (
          <RecordList>
            {faqs.map((faq) => (
              <li key={faq.id} className="cq px-4 py-3">
                <div className="flex flex-col gap-3 cq-sm:flex-row cq-sm:items-start">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-content">{faq.question}</p>
                  <p className="line-clamp-2 text-sm text-content-secondary">{faq.answer}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    data-faq-edit={faq.id}
                    aria-label={`Edit ${faq.question}`}
                    onClick={() => openEdit(faq)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Delete ${faq.question}`}
                    onClick={() => {
                      returnTo.current = 'add';
                      setDeleteError(null);
                      setDeleteTarget(faq);
                    }}
                  >
                    Delete
                  </Button>
                </div>
                </div>
              </li>
            ))}
          </RecordList>
        )}
      </Section>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            focusReturn();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this FAQ?</AlertDialogTitle>
            <AlertDialogDescription>
              “{deleteTarget?.question}” will no longer show in this community’s help. This
              can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError ? (
            <AlertBanner status="danger" title="Couldn’t delete" description={deleteError} />
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => {
                void handleDelete();
              }}
            >
              {deleting ? 'Deleting…' : 'Delete FAQ'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageLayout>
  );
}
