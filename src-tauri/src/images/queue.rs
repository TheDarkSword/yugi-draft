use std::{
    cmp::Reverse,
    collections::{BinaryHeap, HashMap, HashSet},
    sync::Mutex,
};

use tokio::sync::Notify;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Priority {
    Background,
    Format,
    Owned,
    Visible,
}

#[derive(Debug, Default)]
struct Inner {
    heap: BinaryHeap<(Priority, Reverse<u64>, u32)>,
    queued: HashMap<u32, Priority>,
    in_flight: HashSet<u32>,
    next_seq: u64,
    closed: bool,
}

/// Download order: higher priority first, then insertion order. Raising the priority of a queued
/// card pushes a new heap entry; the stale one is skipped when popped.
#[derive(Debug, Default)]
pub struct DownloadQueue {
    inner: Mutex<Inner>,
    wake: Notify,
}

impl DownloadQueue {
    pub fn push(&self, card_id: u32, priority: Priority) {
        let mut inner = self.lock();
        if inner.in_flight.contains(&card_id)
            || inner.queued.get(&card_id).is_some_and(|&p| p >= priority)
        {
            return;
        }
        inner.queued.insert(card_id, priority);
        let seq = inner.next_seq;
        inner.next_seq += 1;
        inner.heap.push((priority, Reverse(seq), card_id));
        drop(inner);
        self.wake.notify_one();
    }

    pub fn push_all(&self, card_ids: impl IntoIterator<Item = u32>, priority: Priority) {
        for card_id in card_ids {
            self.push(card_id, priority);
        }
        self.wake.notify_waiters();
    }

    pub async fn pop(&self) -> Option<u32> {
        loop {
            let wake = self.wake.notified();
            tokio::pin!(wake);
            wake.as_mut().enable();
            {
                let mut inner = self.lock();
                if inner.closed {
                    return None;
                }
                while let Some((priority, _, card_id)) = inner.heap.pop() {
                    if inner.queued.get(&card_id) == Some(&priority) {
                        inner.queued.remove(&card_id);
                        inner.in_flight.insert(card_id);
                        return Some(card_id);
                    }
                }
            }
            wake.await;
        }
    }

    pub fn finished(&self, card_id: u32) {
        self.lock().in_flight.remove(&card_id);
    }

    pub fn close(&self) {
        self.lock().closed = true;
        self.wake.notify_waiters();
    }

    #[must_use]
    pub fn pending(&self) -> usize {
        let inner = self.lock();
        inner.queued.len() + inner.in_flight.len()
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use std::{sync::Arc, time::Duration};

    use super::*;

    #[tokio::test]
    async fn pops_by_priority_then_insertion_order() {
        let queue = DownloadQueue::default();
        queue.push_all([1, 2, 3], Priority::Background);
        queue.push(4, Priority::Owned);
        queue.push(3, Priority::Visible);
        queue.push(2, Priority::Background);

        let mut order = vec![];
        for _ in 0..4 {
            order.push(queue.pop().await.unwrap());
        }
        assert_eq!(order, [3, 4, 1, 2]);
    }

    #[tokio::test]
    async fn ignores_cards_already_downloading() {
        let queue = DownloadQueue::default();
        queue.push(1, Priority::Background);
        assert_eq!(queue.pop().await, Some(1));
        queue.push(1, Priority::Visible);
        assert_eq!(queue.pending(), 1);
        queue.finished(1);
        assert_eq!(queue.pending(), 0);
    }

    #[tokio::test]
    async fn wakes_waiting_workers_and_closes() {
        let queue = Arc::new(DownloadQueue::default());
        let worker = tokio::spawn({
            let queue = queue.clone();
            async move { (queue.pop().await, queue.pop().await) }
        });
        tokio::time::sleep(Duration::from_millis(20)).await;
        queue.push(7, Priority::Background);
        tokio::time::sleep(Duration::from_millis(20)).await;
        queue.close();
        assert_eq!(worker.await.unwrap(), (Some(7), None));
    }
}
