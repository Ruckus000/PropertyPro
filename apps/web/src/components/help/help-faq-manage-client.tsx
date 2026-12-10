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
import { ApiRequestError } from '@/lib/api/request-json';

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
  // What the form was opened with, to tell whether the person has typed anything.
  const [opened, setOpened] = useState({ question: '', answer: '' });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A switch (Add FAQ, or Edit on another row) waiting on "Discard your changes?".
  const [pendingSwitch, setPendingSwitch] = useState<'new' | ManageFaqItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ManageFaqItem | null>(null);
  // The dialog animates closed after deleteTarget is cleared; keep its words until then.
  const [deleteShown, setDeleteShown] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const addButtonRef = useRef<HTMLButtonElement>(null);
  const questionRef = useRef<HTMLInputElement>(null);
  // Where focus goes when the form closes: an Edit button id, or the Add button.
  const formReturn = useRef<number | 'add'>('add');
  // Where focus goes when the delete dialog closes: a CSS selector, else the Add button.
  const deleteReturn = useRef<string | null>(null);

  const updateFaq = useUpdateFaq(communityId);
  const createFaq = useCreateFaq(communityId);
  const deleteFaq = useDeleteFaq(communityId);

  const editingFaq = typeof formFor === 'number' ? (faqs.find((f) => f.id === formFor) ?? null) : null;
  const dirty = formFor !== null && (question !== opened.question || answer !== opened.answer);

  useEffect(() => {
    if (formFor !== null) questionRef.current?.focus();
  }, [formFor]);

  function focusSelector(selector: string | null) {
    // After the DOM settles: a closed form's row is still in the list.
    requestAnimationFrame(() => {
      const el = selector ? document.querySelector<HTMLElement>(selector) : null;
      (el ?? addButtonRef.current)?.focus();
    });
  }

  function closeForm(options: { focus?: boolean } = {}) {
    setFormFor(null);
    setQuestion('');
    setAnswer('');
    setOpened({ question: '', answer: '' });
    setSaveError(null);
    if (options.focus !== false) {
      focusSelector(formReturn.current === 'add' ? null : `[data-faq-edit="${formReturn.current}"]`);
    }
  }

  function openAdd() {
    formReturn.current = 'add';
    setSaveError(null);
    setQuestion('');
    setAnswer('');
    setOpened({ question: '', answer: '' });
    setFormFor('new');
    // Also here, not only in the effect: adding while already adding changes no state,
    // so the effect does not run and this is the only refocus.
    questionRef.current?.focus();
  }

  function openEdit(faq: ManageFaqItem) {
    formReturn.current = faq.id;
    setSaveError(null);
    setQuestion(faq.question);
    setAnswer(faq.answer);
    setOpened({ question: faq.question, answer: faq.answer });
    setFormFor(faq.id);
    questionRef.current?.focus();
  }

  function requestAdd() {
    if (formFor === 'new') {
      questionRef.current?.focus();
    } else if (dirty) {
      setPendingSwitch('new');
    } else {
      openAdd();
    }
  }

  function requestEdit(faq: ManageFaqItem) {
    if (formFor === faq.id) {
      questionRef.current?.focus();
    } else if (dirty) {
      setPendingSwitch(faq);
    } else {
      openEdit(faq);
    }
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

  function askDelete(faq: ManageFaqItem) {
    deleteReturn.current = `[data-faq-delete="${faq.id}"]`;
    setDeleteError(null);
    setDeleteShown(faq.question);
    setDeleteTarget(faq);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteFaq.mutateAsync(target.id);
      toast.success('FAQ removed.');
    } catch (error) {
      // Another manager already deleted it: the row is gone, so say so and drop it here too.
      if (!(error instanceof ApiRequestError && error.status === 404)) {
        setDeleteError(failureMessage(error, 'We couldn’t delete this FAQ. Please try again.'));
        setDeleting(false);
        return;
      }
      toast.success('That FAQ was already removed.');
    }
    const index = faqs.findIndex((faq) => faq.id === target.id);
    const next = faqs[index + 1];
    deleteReturn.current = next ? `[data-faq-edit="${next.id}"]` : null;
    setFaqs((current) => current.filter((faq) => faq.id !== target.id));
    if (formFor === target.id) closeForm({ focus: false });
    setDeleteTarget(null);
    setDeleting(false);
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
            <Button ref={addButtonRef} onClick={requestAdd}>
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
                maxLength={500}
                onChange={(event) => setQuestion(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="faq-answer">Answer</Label>
              <Textarea
                id="faq-answer"
                value={answer}
                maxLength={5000}
                onChange={(event) => setAnswer(event.target.value)}
                rows={8}
              />
            </div>
          </div>
          <SectionFooter>
            <Button variant="outline" disabled={saving} onClick={() => closeForm()}>
              Cancel
            </Button>
            <Button
              disabled={saving || !question.trim() || !answer.trim()}
              onClick={() => {
                void handleSave();
              }}
            >
              {saving ? 'Saving…' : editingFaq ? 'Save changes' : 'Save FAQ'}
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
              <Button variant="outline" onClick={requestAdd}>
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
                    <p className="break-words text-sm font-medium text-content">{faq.question}</p>
                    <p className="line-clamp-2 break-words text-sm text-content-secondary">{faq.answer}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      data-faq-edit={faq.id}
                      aria-label={`Edit ${faq.question}`}
                      onClick={() => requestEdit(faq)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      data-faq-delete={faq.id}
                      aria-label={`Delete ${faq.question}`}
                      onClick={() => askDelete(faq)}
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
            focusSelector(deleteReturn.current);
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this FAQ?</AlertDialogTitle>
            <AlertDialogDescription>
              “{deleteShown}” will no longer show in this community’s help. This can’t be undone.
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

      <AlertDialog
        open={pendingSwitch !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSwitch(null);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            // Keep editing: back to the question. Discard: the form's own effect already focused it.
            event.preventDefault();
            questionRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            <AlertDialogDescription>
              What you typed in this FAQ hasn’t been saved. If you switch now, it will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                const next = pendingSwitch;
                setPendingSwitch(null);
                if (next === 'new') openAdd();
                else if (next) openEdit(next);
              }}
            >
              Discard
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageLayout>
  );
}
