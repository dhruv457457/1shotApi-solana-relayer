import { getCredit, spendCredit } from "@/lib/credits";


export function GET(){
    return Response.json(getCredit());
}

export function POST(){
    const credits = spendCredit()

    if(!credits){
        return Response.json({error:'No credits left'},{status:409})

    }

    return Response.json(credits)
}