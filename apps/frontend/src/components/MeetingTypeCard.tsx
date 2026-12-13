import { Card, Button } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import type { MeetingType } from '@calendar/api-client';

export function MeetingTypeCard({ item, onDelete }: { item: MeetingType; onDelete?: () => void }) {
  return (
    <Card component="article" className="type-card">
      <h2>{item.name}</h2>
      <p className="type-description">{item.description}</p>
      <p className="duration-chip">Длительность · {item.durationMinutes} мин</p>
      <Link
        className={onDelete ? 'text-link' : 'action-link'}
        to="/book/$code"
        params={{ code: item.code }}
      >
        {onDelete ? `${window.location.origin}/book/${item.code}` : 'Подробнее'}
      </Link>
      {onDelete && (
        <div className="type-actions">
          <Button variant="light" aria-label={`Удалить тип ${item.name}`} onClick={onDelete}>
            Удалить
          </Button>
        </div>
      )}
    </Card>
  );
}
