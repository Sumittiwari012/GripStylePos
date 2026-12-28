import React, { useState } from 'react';

// Settings page with one tab per section.
// To add settings: add a { id, icon, title, content } entry to the list passed in.
function SettingsTabs({ sections }) {
  const [activeId, setActiveId] = useState(sections[0].id);
  const active = sections.find((s) => s.id === activeId) ?? sections[0];

  return (
    <div className="pos-settings">
      <div className="pos-tabs" role="tablist" aria-label="Settings sections">
        {sections.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === active.id} onClick={() => setActiveId(s.id)}>
            <span aria-hidden="true">{s.icon}</span> {s.title}
          </button>
        ))}
      </div>
      <section role="tabpanel" aria-label={active.title}>
        <h3>{active.title}</h3>
        {active.content}
      </section>
    </div>
  );
}

export default SettingsTabs;
