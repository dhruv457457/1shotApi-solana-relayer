export function PaymentRecipient({ address, valid }: { address: string; valid: boolean }) {
  return (
    <>
      <details>
        <summary>
          Payment recipient · {address.slice(0, 4)}…{address.slice(-4)}
        </summary>
        <small style={{ overflowWrap: 'anywhere' }}>{address}</small>
      </details>
      {!valid && (
        <small role="alert">
          Use a valid merchant address different from your connected wallet.
        </small>
      )}
    </>
  )
}
