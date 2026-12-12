import { Button, cn } from '@heroui/react'
import { PlusIcon } from 'lucide-react'

export interface AddButtonProps {
  onPress: () => void
}

export function AddButton({ onPress }: AddButtonProps) {
  return (
    <div
      className={cn(
        'absolute inset-px z-10',
        'flex items-center justify-center',
        '[@media(hover:hover)]:bg-background/50 [@media(hover:hover)]:backdrop-blur-xs',
        'rounded-lg',
        'cursor-pointer',
        '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:hover:opacity-100',
        'transition-opacity'
      )}
      onClick={(evt) => {
        if (evt.target === evt.currentTarget) {
          onPress()
        }
      }}
    >
      <Button
        size="sm"
        radius="full"
        color="primary"
        isIconOnly
        onPress={onPress}
      >
        <PlusIcon className="size-4" />
      </Button>
    </div>
  )
}
