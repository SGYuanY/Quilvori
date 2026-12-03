// Shared by Quilvori and the SillyTavern extension. The caller supplies the
// current branch, up to the message being replayed. Scanning never commits state.
(() => {
  type RecordValue = Record<string, unknown>;
  type Choice = 'reveal' | 'alternative';
  type Rule = {version: 1; id: string; speaker: string; reveal: string; alternative: string};
  type Event = {version: 1; ruleId: string; choice: Choice; text: string};
  type Decision = {status: 'locked' | 'eligible' | 'other-speaker'; choice: Choice | null; turn: number | null};
  type Evidence = {choice: Choice; turn: number};
  type Lookup = (ruleId: string) => Evidence | undefined;

  function record(value: unknown): value is RecordValue {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function hasMetadata(value: unknown): value is RecordValue {
    return record(value) && (Object.hasOwn(value, 'quilvori_story') || Object.hasOwn(value, 'quilvori_story_enabled'));
  }

  function metadata(entry: unknown): RecordValue | null {
    if (!record(entry)) return null;
    if (hasMetadata(entry.stExtensions)) return entry.stExtensions;
    return hasMetadata(entry.extensions) ? entry.extensions : null;
  }

  function hasRule(entry: unknown): boolean {
    return metadata(entry) !== null;
  }

  // Visible names are case-sensitive. NFC makes composed/decomposed names
  // equivalent without conflating distinct speakers through locale folding.
  function name(text: string): string {
    return text.trim().normalize('NFC');
  }

  function parseRule(value: unknown): Rule | null {
    if (!record(value) || value.version !== 1 || typeof value.id !== 'string' ||
        typeof value.speaker !== 'string' || typeof value.reveal !== 'string' ||
        (value.alternative !== undefined && typeof value.alternative !== 'string')) return null;
    const id = value.id.trim(), reveal = value.reveal.trim(), alternative = value.alternative?.trim() ?? '';
    if (!id || !reveal || name(reveal) === name(alternative)) return null;
    return {version: 1, id, speaker: name(value.speaker), reveal, alternative};
  }

  function rule(entry: unknown): Rule | null {
    return parseRule(metadata(entry)?.quilvori_story);
  }

  function authoredEnabled(entry: unknown): boolean {
    if (!record(entry)) return false;
    // Locally, the ordinary editor switch owns the state. Exported gates use a
    // separate bit because the native switch stays off outside the extension.
    if (hasMetadata(entry.stExtensions)) return entry.enabled !== false;
    if (hasMetadata(entry.extensions)) return entry.extensions.quilvori_story_enabled === true;
    return entry.enabled !== false && entry.disable !== true;
  }

  function marker(input: unknown, choice: unknown, text: unknown): Event | null {
    const parsed = parseRule(input);
    if (!parsed || (choice !== 'reveal' && choice !== 'alternative') ||
        (choice === 'alternative' && !parsed.alternative) || typeof text !== 'string' || !text.trim()) return null;
    return {version: 1, ruleId: parsed.id, choice, text};
  }

  function activeMarker(message: RecordValue): unknown {
    const extra = record(message.extra) ? message.extra : null;
    // A declared swipe selects its own metadata even when two versions have
    // identical text. Never search other swipes or recover a retired marker.
    if (Array.isArray(message.swipes)) {
      const index = message.swipe_id;
      if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 ||
          message.swipes[index] !== message.mes || !Array.isArray(message.swipe_info)) return null;
      const selected: unknown = message.swipe_info[index];
      return record(selected) && record(selected.extra) ? selected.extra.quilvori_story_event : null;
    }
    return extra?.quilvori_story_event;
  }

  function event(message: unknown): Event | null {
    if (!record(message) || message.is_user !== true || (message.is_system !== undefined && message.is_system !== false) ||
        typeof message.mes !== 'string' || !message.mes) return null;
    const value = activeMarker(message);
    if (!record(value) || value.version !== 1 || typeof value.ruleId !== 'string' || !value.ruleId ||
        (value.choice !== 'reveal' && value.choice !== 'alternative') || value.text !== message.mes) return null;
    return {version:1,ruleId:value.ruleId,choice:value.choice,text:message.mes};
  }

  function decide(input: unknown, speaker: unknown, find: Lookup | null): Decision {
    const parsed = parseRule(input);
    if (!parsed || !find) return {status: 'locked', choice: null, turn: null};
    if (parsed.speaker && (typeof speaker !== 'string' || name(speaker) !== parsed.speaker)) {
      return {status: 'other-speaker', choice: null, turn: null};
    }
    const evidence = find(parsed.id);
    if (evidence) return {status: evidence.choice === 'reveal' ? 'eligible' : 'locked', ...evidence};
    return {status: 'locked', choice: null, turn: null};
  }

  function decision(input: unknown, messages: unknown, speaker: unknown): Decision {
    if (!Array.isArray(messages)) return decide(input,speaker,null);
    return decide(input,speaker,id => {
      for (let index = messages.length - 1; index >= 0; index--) {
        const evidence = event(messages[index]);
        if (evidence?.ruleId === id) return {choice:evidence.choice, turn:index + 1};
      }
      return undefined;
    });
  }

  // This snapshot belongs to one candidate scan. Only choices and positions
  // are retained; a new scan reads the current swipe/edited transcript again.
  function evaluator(messages: unknown, speaker: unknown): (input: unknown) => Decision {
    if (!Array.isArray(messages)) return input => decide(input,speaker,null);
    const latest = new Map<string,Evidence>();
    for (let index = 0; index < messages.length; index++) {
      const evidence = event(messages[index]);
      if (evidence) latest.set(evidence.ruleId,{choice:evidence.choice, turn:index + 1});
    }
    const find: Lookup = id => latest.get(id);
    return input => decide(input,speaker,find);
  }

  Object.assign(globalThis, {TAStoryRules: {rule, hasRule, authoredEnabled, marker, event, decision, evaluator}});
})();
