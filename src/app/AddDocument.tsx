// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { useEffect, useRef, useState } from 'react';

interface Props {
  /** True when documents never leave the browser. */
  stays: boolean;
  onClose: () => void;
  onFile: (file: File) => Promise<string | null>;
  onText: (input: { name: string; text: string; format: 'markdown' }) => Promise<string | null>;
}

export function AddDocument({ stays, onClose, onFile, onText }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const finish = (message: string | null) => {
    if (message) setProblem(message);
    else onClose();
  };

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="add-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onText({ name: name || 'Pasted text', text, format: 'markdown' }).then(finish);
        }}
      >
        <h2 id="add-title">Add a document</h2>
        <p>
          {stays
            ? 'Your text stays in this browser tab. It is not uploaded, and it is gone when you close the tab.'
            : 'The document is saved in this server’s database.'}
        </p>
        <label className="file">
          <span>Choose a .txt or .md file, up to 512 KB</span>
          <input
            type="file"
            accept=".txt,.text,.md,.markdown,text/plain,text/markdown"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onFile(file).then(finish);
            }}
          />
        </label>
        <label>
          Or paste text
          <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label>
          Name
          <input type="text" value={name} maxLength={80} placeholder="Pasted text" onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="failure" role="alert">
          {problem}
        </p>
        <div className="dialog-row">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Add text
          </button>
        </div>
      </form>
    </dialog>
  );
}
