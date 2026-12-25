import { useCallback, useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CategorySections } from './CategorySections';

const album = (id, name, category) => ({
  id,
  name,
  category,
  description: '',
  imageUrl: '',
  latestEpisode: { id: id * 10, title: `${name}节目`, onlineTime: id, duration: 60000, audioUrl: `https://cdn.example/${id}.aac` },
});

const albums = [
  album(1, '新闻专辑', 'news'),
  ...Array.from({ length: 130 }, (_, index) => album(1000 + index, `汽车专辑${index + 1}`, 'car')),
];

function Harness() {
  const [favoriteIds, setFavoriteIds] = useState([]);
  const toggle = useCallback(id => {
    setFavoriteIds(previous => previous.includes(id) ? previous.filter(item => item !== id) : [id, ...previous]);
  }, []);
  return <CategorySections albums={albums} onOpenAlbum={() => {}} favoriteIds={favoriteIds} onToggleFavorite={toggle} />;
}

describe('CategorySections list stability', () => {
  afterEach(cleanup);

  it('keeps expanded category rows, loaded count and focus when another category is favorited', () => {
    const { container } = render(<Harness />);
    const carSection = () => container.querySelectorAll('.category-section')[1];

    fireEvent.click(within(carSection()).getByRole('button', { name: /汽车蔚来/ }));
    expect(carSection().querySelectorAll('.album-row')).toHaveLength(100);
    fireEvent.click(within(carSection()).getByRole('button', { name: '加载更多专辑' }));
    expect(carSection().querySelectorAll('.album-row')).toHaveLength(130);

    const focusedRow = carSection().querySelectorAll('.album-result')[60];
    focusedRow.focus();
    expect(document.activeElement).toBe(focusedRow);

    fireEvent.click(screen.getByRole('button', { name: '收藏 新闻专辑' }));

    expect(screen.getByRole('button', { name: '取消收藏 新闻专辑' })).toHaveAttribute('aria-pressed', 'true');
    expect(carSection().querySelectorAll('.album-row')).toHaveLength(130);
    expect(carSection().querySelectorAll('.album-result')[60]).toBe(focusedRow);
    expect(document.activeElement).toBe(focusedRow);
  });

  it('does not reset the loaded count when an album inside the expanded category is favorited', () => {
    const { container } = render(<Harness />);
    const carSection = () => container.querySelectorAll('.category-section')[1];

    fireEvent.click(within(carSection()).getByRole('button', { name: /汽车蔚来/ }));
    fireEvent.click(within(carSection()).getByRole('button', { name: '加载更多专辑' }));
    expect(carSection().querySelectorAll('.album-row')).toHaveLength(130);

    fireEvent.click(within(carSection()).getByRole('button', { name: '收藏 汽车专辑70' }));

    expect(screen.getByRole('button', { name: '取消收藏 汽车专辑70' })).toHaveAttribute('aria-pressed', 'true');
    expect(carSection().querySelectorAll('.album-row')).toHaveLength(130);
  });
});
