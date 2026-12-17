export type CreditCardProps ={
  balance:number
  refillAt: number
}
export type CreditBalance ={balance:number}
export type TokenAccount = {
  account: {
    data: {
      parsed: {
        info: {
          tokenAmount: { uiAmountString: string }
        }
      }
    }
  }
}
