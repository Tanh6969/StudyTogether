import './conversationTimestamp.css';

const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const detailedFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23', timeZoneName: 'short',
});

/** The original send/speech instant, displayed in the viewer’s timezone. */
export function ConversationTimestamp({ value }: { value?: string | number | null }) {
  if (value == null || value === '') return null;
  const instant = new Date(value);
  if (!Number.isFinite(instant.valueOf())) return null;
  return (
    <time className="conversation-timestamp" dateTime={instant.toISOString()} title={detailedFormat.format(instant)}>
      {dateFormat.format(instant)} · {timeFormat.format(instant)}
    </time>
  );
}
