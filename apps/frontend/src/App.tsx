import { getHealth } from '@calendar/api-client';
import { Container, Title } from '@mantine/core';
import { useEffect, useState } from 'react';

export function App() {
  const [apiStatus, setApiStatus] = useState('Проверка соединения…');

  useEffect(() => {
    const controller = new AbortController();

    void getHealth({
      baseUrl: window.location.origin,
      signal: controller.signal,
      throwOnError: true,
    })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setApiStatus(data.status === 'ok' ? 'API доступен' : 'Некорректный ответ API');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setApiStatus('API недоступен');
        }
      });

    return () => controller.abort();
  }, []);

  return (
    <main>
      <Container size="sm" py="xl">
        <Title>Календарь звонков</Title>
        <p>Каркас сервиса бронирования встреч. Функциональность появится позже.</p>
        <output>{apiStatus}</output>
      </Container>
    </main>
  );
}
