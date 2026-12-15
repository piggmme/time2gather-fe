import { Tabs as TabsRa } from 'radix-ui'
import type { TabsProps, TabsListProps, TabsTriggerProps, TabsContentProps } from '@radix-ui/react-tabs'
import { useRef, useEffect, useCallback, useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from '@radix-ui/react-icons'
import { useTranslation } from '../../hooks/useTranslation'
import styles from './Tabs.module.scss'

const TabsRoot = (props: TabsProps) => <TabsRa.Root {...props} className={styles.Root} />
const TabsList = ({ resultNavigation, ...props }: TabsListProps & { resultNavigation?: boolean }) => {
  const ref = useRef<HTMLDivElement>(null)
  const scrollButton = useRef<HTMLButtonElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [atEnd, setAtEnd] = useState(false)
  const { t, locale } = useTranslation()
  const rtl = ['ar', 'ar-EG', 'ur'].includes(locale)
  useEffect(() => {
    const list = ref.current
    if (!list) return
    const update = () => {
      // Measure the space tabs would have without the scroll button itself.
      const availableWidth = list.clientWidth + (scrollButton.current?.offsetWidth ?? 0)
      setOverflow(list.scrollWidth > availableWidth + 1)
      setAtEnd(Math.abs(list.scrollLeft) >= list.scrollWidth - list.clientWidth - 2)
    }
    const observer = new ResizeObserver(update)
    observer.observe(list)
    for (const child of list.children) observer.observe(child)
    update()
    list.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', update)
    }
  }, [locale, props.children])
  return (
    <div className={styles.ListFrame} data-result={resultNavigation} data-fade={resultNavigation && overflow && !atEnd}>
      <TabsRa.List {...props} ref={ref} className={styles.List} />
      {overflow && (
        <button
          ref={scrollButton}
          type='button'
          className={styles.ScrollNext}
          aria-label={t('common.next')}
          onClick={() => {
            const list = ref.current
            if (!list) return
            const direction = getComputedStyle(list).direction === 'rtl' ? -1 : 1
            const end = Math.abs(list.scrollLeft) >= list.scrollWidth - list.clientWidth - 2
            const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
            if (end) list.scrollTo({ left: 0, behavior })
            else list.scrollBy({ left: direction * list.clientWidth * 0.75, behavior })
          }}
        >
          {rtl ? <ChevronLeftIcon aria-hidden='true' /> : <ChevronRightIcon aria-hidden='true' />}
        </button>
      )}
    </div>
  )
}

const TabsTrigger = (props: TabsTriggerProps) => {
  const triggerRef = useRef<HTMLButtonElement>(null)

  const scrollIntoView = useCallback(() => {
    if (!triggerRef.current) return

    // 부모 List 요소 찾기
    let parent = triggerRef.current.parentElement
    let listElement: HTMLElement | null = null

    while (parent) {
      if (parent.classList.contains(styles.List)) {
        listElement = parent
        break
      }
      parent = parent.parentElement
    }

    if (!listElement) return

    const triggerElement = triggerRef.current
    const triggerRect = triggerElement.getBoundingClientRect()
    const listRect = listElement.getBoundingClientRect()

    // 탭이 리스트 영역 밖에 있는지 확인
    const isOutOfView
      = triggerRect.left < listRect.left
        || triggerRect.right > listRect.right

    if (isOutOfView) {
      // 탭을 보이도록 스크롤
      listElement.scrollBy({
        left: triggerRect.left < listRect.left ? triggerRect.left - listRect.left : triggerRect.right - listRect.right,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    }
  }, [])

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    // 원본 onClick 실행
    props.onClick?.(e)

    // 탭이 활성화된 후 스크롤 (약간의 지연)
    setTimeout(() => {
      scrollIntoView()
    }, 50)
  }

  // data-state가 active로 변경될 때도 스크롤 (value prop으로 변경된 경우 대응)
  useEffect(() => {
    const element = triggerRef.current
    if (!element) return

    const observer = new MutationObserver(() => {
      if (element.getAttribute('data-state') === 'active') {
        // 약간의 지연을 주어 DOM 업데이트 완료 대기
        setTimeout(() => {
          scrollIntoView()
        }, 50)
      }
    })

    observer.observe(element, {
      attributes: true,
      attributeFilter: ['data-state'],
    })

    return () => {
      observer.disconnect()
    }
  }, [scrollIntoView])

  return (
    <TabsRa.Trigger
      {...props}
      ref={triggerRef}
      onClick={handleClick}
      className={styles.Trigger}
    />
  )
}

const TabsContent = (props: TabsContentProps) => <TabsRa.Content {...props} className={styles.Content} />

export const Tabs = {
  Root: TabsRoot,
  List: TabsList,
  Trigger: TabsTrigger,
  Content: TabsContent,
}
