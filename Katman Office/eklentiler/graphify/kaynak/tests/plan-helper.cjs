// Takım testlerinde plan onay kapısını otomatik onaylar (kullanıcı "Onayla"ya basmış gibi).
function approvePlans(office){
  const review=office.reviewPlan.bind(office);
  office.reviewPlan=(...args)=>{
    const pending=review(...args);
    const d=office.s.decisions.findLast(d=>d.kind==='plan'&&d.status==='Onay bekliyor');
    if(d)office.planReview(d.id,'approve');
    return pending;
  };
  return office;
}
module.exports={approvePlans};
